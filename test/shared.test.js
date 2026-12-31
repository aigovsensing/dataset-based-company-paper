import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { SHARED, rootPath } from '../scripts/sync-shared.js';
import { htmlToText, htmlToBody, extractEvidence } from '../docs/evidence.js';
import { createDoiLookup } from '../docs/affiliation.js';
import { dedupe, search, normalize } from '../docs/lib.js';
import { fetchJson } from '../lib/http.js';

const read = (p) => readFileSync(rootPath(p), 'utf8');

test('공용 파일은 서버·정적 버전이 같다 (다르면 npm run sync)', () => {
  for (const [a, b] of [...SHARED, ['data/major-company-list.json', 'docs/data/major-company-list.json']]) assert.equal(read(a), read(b), `${a} != ${b}`);
});

// 브라우저 전역을 흉내 내어 화면 공용 스크립트를 불러온다
function loadUi(lang = 'ko') {
  const mem = new Map([['lang', lang]]);
  const localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const document = { documentElement: { dataset: {} }, querySelectorAll: () => [], addEventListener() {} };
  const window = { localStorage };
  const ctx = vm.createContext({ window, document, localStorage, navigator: { language: lang } });
  vm.runInContext(read('docs/i18n.js'), ctx); vm.runInContext(read('docs/results-ui.js'), ctx);
  return { ui: window.RESULTS_UI, i18n: window.I18N, mem };
}
const paper = (o = {}) => ({ title: 'P', year: 2024, companies: ['IBM'], url: 'https://arxiv.org/abs/2401.00001', arxivId: '2401.00001', dataset: 'D', venueInfo: { abbr: 'ACL' }, ...o });

test('한국어·영어 사전의 키가 같고 화면에서 쓰는 키가 모두 있다', () => {
  const src = read('docs/i18n.js');
  const dict = vm.runInNewContext(`(${src.slice(src.indexOf('const DICT = ') + 13, src.indexOf('\n  };') + 4)})`);
  assert.deepEqual(Object.keys(dict.ko).sort(), Object.keys(dict.en).sort());
  for (const f of ['docs/index.html', 'public/index.html']) for (const m of read(f).matchAll(/data-i18n(?:-\w+)?="(\w+)"/g)) assert.ok(dict.ko[m[1]], `${f}: ${m[1]}`);
  for (const f of ['docs/app.js', 'public/app.js', 'docs/results-ui.js', 'docs/results-view.js']) for (const m of read(f).matchAll(/\bt\('(\w+)'/g)) assert.ok(dict.ko[m[1]], `${f}: ${m[1]}`);
});

test('참고문헌에만 있는 데이터셋은 활용 근거로 잡지 않는다', () => {
  const bib = '<section id="bib" class="ltx_bibliography"><h2>References</h2><ul><li>Llms4ol: Large language models for ontology learning.</li></ul></section>';
  const ev = (body) => extractEvidence(htmlToText(`<p>${body}</p>${bib}<p>Appendix text follows here.</p>`), ['LLMs4OL']);
  assert.deepEqual(ev('We study taxonomies in general.'), { level: 'none', mentions: 0, snippets: [] });
  assert.equal(ev('In particular, LLMs4OL [7] introduces a novel approach to ontology learning.').level, 'mentioned');
  assert.equal(ev('The authors of LLMs4OL also explored information extraction.').level, 'mentioned');
  assert.equal(ev('We evaluate our model on the LLMs4OL benchmark.').level, 'used');
  assert.equal(ev('All models were trained on LLMs4OL and other corpora.').level, 'used');
});

// 실제 논문(MTEB·WebLINX 인용)에서 잘못 판정됐던 문장들
test('데이터셋을 직접 쓴 문장만 활용 문구로 본다', () => {
  const level = (s, k = 'MTEB') => extractEvidence(s, [k]).level;
  const used = [
    'We evaluate the trained model on the MTEB benchmark ( Muennighoff et al., 2023 ) .',
    'We evaluate xPRT against five state-of-the-art objectives on MTEB English v2, continuing pretraining from a public checkpoint.',
    'We evaluate state-of-the-art models on MTEB.',
    'For MTEB, we reported average of each group of tasks.',
    'Every model is trained with a batch size of 512, and evaluated with the mteb library ( Muennighoff et al., 2023 ) .',
    'Table 2 compares SSR against leading open-source embedding models of similar scale on the MTEB ( Muennighoff et al., 2022 ) leaderboard.',
    'Table 12: B1ade-embed MTEB leaderboard results (56 datasets, all tasks).',
    'Our smaller retriever models achieve high performance on BEIR ( Thakur et al., 2021 ) and MTEB.',
    'Full dialogue outperformed the last utterance on MTEB.',
  ];
  const mentioned = [
    'We choose several embedding models that are competitive on MTEB benchmark ( Muennighoff et al., 2022 ) .',
    'We use the SFR-Embedding-2_R model ( Meng* et al., 2024 ) , as it was the leader on the huggingface MTEB leaderboard at the time.',
    'We obtain embeddings from Universal AnglE Embedding [ 38 ] , which is the SOTA in the MTEB benchmark [ 39 ] at the time of writing.',
    'In our study, we employed the text-embedding-3-large model, which achieved a % accuracy in MTEB ( Muennighoff et al., 2022 ) eval.',
    'We tested our method on several state-of-the-art models from the MTEB text embedding benchmark [ 48 ] , including e5-base-v2 [ 51 ] .',
    'In popular benchmarks like MTEB [ 29 ] , the quality of embedding models is measured by training a classifier; In contrast, here we do not assume labels for training.',
    'Recent works ( Wang et al., 2022a ; Su et al., 2023 ) have demonstrated promising results on the MTEB benchmark.',
    'We need a modern benchmark with diverse task coverage, mirroring the role of the massive benchmark (MTEB) Muennighoff et al. (2022) for text.',
    'We did not evaluate on MTEB.',
  ];
  for (const s of used) assert.equal(level(s), 'used', s);
  for (const s of mentioned) assert.equal(level(s), 'mentioned', s);
});

test('활용 문구: 제목은 떼고, 줄 중간 개행·et al. 에서 끊지 않으며, 긴 문장도 버리지 않는다', () => {
  const e = extractEvidence(htmlToBody('<h3>5.1 MTEB Results</h3><p>We evaluate the model of Lee et al. (2024) on the\nfull MTEB benchmark.</p><p>Prior studies achieve strong results on MTEB.</p>'), ['MTEB']);
  assert.deepEqual(e.snippets, ['We evaluate the model of Lee et al. (2024) on the full MTEB benchmark.']);
  const long = extractEvidence(`${'cell value '.repeat(80)}MTEB ${'cell value '.repeat(80)}`, ['MTEB']);
  assert.ok(long.level === 'mentioned' && long.snippets.length === 1 && long.snippets[0].includes('MTEB') && long.snippets[0].length < 520);
});

test('복사 문구는 활용 문구가 있거나 사람이 확인했을 때만 활용을 단정한다', () => {
  const { ui, i18n } = loadUi();
  const asserted = i18n.t('claimUsageText', { co: 'IBM', ds: 'D' });
  for (const evidence of [null, { level: 'none', mentions: 0, snippets: [] }, { level: 'mentioned', mentions: 1, snippets: ['D is a dataset.'] }]) {
    assert.ok(!ui.claimText(paper({ evidence })).includes(asserted));
  }
  const used = paper({ evidence: { level: 'used', mentions: 3, snippets: ['We evaluate on D.'] } });
  assert.ok(ui.claimText(used).includes(asserted) && ui.claimText(used).includes('We evaluate on D.') && ui.claimText(used).includes(i18n.t('claimAuto')));
  const none = paper({ arxivId: '2401.00009', evidence: null });
  ui.setReview(none, { status: 'ok' });
  assert.ok(ui.claimText(none).includes(asserted) && !ui.claimText(none).includes(i18n.t('claimAuto')));
});

test('검토 상태는 저장되고 필터·CSV 에 반영된다', () => {
  const { ui, mem } = loadUi();
  const r = paper({ evidence: null });
  assert.ok(ui.matches(r, { usage: '', review: 'todo' }));
  ui.setReview(r, { status: 'no' }); ui.setReview(r, { note: 'a "b" <c>' });
  assert.ok(ui.matches(r, { usage: '', review: 'no' }) && !ui.matches(r, { usage: '', review: 'todo' }) && !ui.matches(r, { usage: 'used', review: '' }));
  assert.equal(JSON.parse(mem.get('reviews'))['D|arxiv:2401.00001'].status, 'no');
  assert.ok(ui.csv([r]).startsWith('\ufeff') && ui.csv([r]).includes('"제외","a ""b"" <c>"'));
  assert.ok(ui.reviewCell(r, 0).includes('a &quot;b&quot; &lt;c&gt;'));
});

test('dedupe 는 출판본을 남기면서 preprint 의 근거를 유지한다', () => {
  const ev = { level: 'used', mentions: 1, snippets: ['x'] };
  const pre = { title: 'A', arxivId: '2401.00001', companies: ['IBM'], evidence: ev, venueInfo: { official: false } };
  const pub = { title: 'a', arxivId: null, companies: ['MS'], evidence: null, venueInfo: { official: true } };
  for (const list of [[pre, pub], [pub, pre]]) {
    const [r] = dedupe(list);
    assert.equal(r.venueInfo.official, true); assert.equal(r.evidence, ev); assert.deepEqual([...r.companies].sort(), ['IBM', 'MS']);
  }
});

test('dedupe 는 제목이 달라도 arXiv ID·DOI 가 같으면 합친다', () => {
  const v = { official: false }, p = (title, o) => ({ title, companies: ['META'], venueInfo: v, ...o });
  assert.equal(dedupe([p('Evaluating X', { arxivId: '2602.00001' }), p('Benchmark X', { arxivId: '2602.00001' })]).length, 1);
  assert.equal(dedupe([p('A', { doi: '10.1/A' }), p('B', { arxivId: '2602.00002' }), p('C', { doi: '10.1/a', arxivId: '2602.00002' })]).length, 1);
  assert.equal(dedupe([p('A', { arxivId: '2602.00001' }), p('B', { arxivId: '2602.00002' }), p('C', { doi: '' }), p('D', { doi: '' })]).length, 4);
});

const withFetch = async (fn, body) => { const orig = globalThis.fetch; globalThis.fetch = async (u) => fn(String(u)); try { await body(); } finally { globalThis.fetch = orig; } };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status });

test('DOI 소속 조회: 429 는 재시도하고, OpenAlex 에 없으면 Crossref 를 쓴다', async () => {
  let n = 0;
  await withFetch((u) => {
    if (u.includes('openalex')) return u.includes('10.1%2Fa') ? (n++ ? json({ authorships: [{ raw_affiliation_strings: ['IBM Research'] }] }) : json({}, 429)) : json({}, 404);
    return u.includes('10.1%2Fb') ? json({ message: { author: [{ affiliation: [{ name: 'Bosch' }] }] } }) : json({}, 404);
  }, async () => {
    const look = createDoiLookup({ gap: 0, backoff: 0 });
    assert.equal(await look('10.1/a'), 'IBM Research'); assert.equal(await look('10.1/b'), 'Bosch');
    assert.equal(await look('10.1/c'), ''); assert.equal(await look(''), '');
  });
});

test('대체 경로는 arXiv ID 가 없는 논문도 DOI 로 찾는다', async () => {
  await withFetch((u) => {
    if (u.includes('/citations')) return json({ data: [{ citingPaper: { paperId: 'a', title: 'Doi Paper', year: 2024, externalIds: { DOI: '10.1/a' } } }, { citingPaper: { paperId: 'b', title: 'Nothing', year: 2024, externalIds: {} } }] });
    if (u.includes('works/doi:10.1%2Fa')) return json({ authorships: [{ institutions: [{ display_name: 'IBM' }] }] });
    if (u.includes('openalex')) return new Response('Insufficient budget', { status: 429 });
    return json({}, 404);
  }, async () => {
    const r = await search({ fromYear: 2023, companies: normalize([{ name: 'IBM' }]), dataset: { name: 'X', url: 'https://arxiv.org/abs/2307.16648' }, apiKey: '', log() {}, progress() {} });
    assert.deepEqual(r.results.map((x) => x.title), ['Doi Paper']); assert.equal(r.results[0].url, 'https://doi.org/10.1/a'); assert.equal(r.skipped, 1);
  });
});

test('연결 실패는 호출 제한이 아니라 네트워크 문제로 안내한다', async () => {
  await withFetch(() => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }); }, async () => {
    await assert.rejects(fetchJson('https://api.example.org/x', { retries: 0 }), /Cannot reach api\.example\.org \(ECONNRESET\)/);
  });
});

test('Semantic Scholar 429(CORS 헤더 없음)와 연결 실패를 구분해 안내한다', async () => {
  const origT = globalThis.setTimeout, origF = globalThis.fetch;
  globalThis.setTimeout = (f) => origT(f, 0); // 재시도 대기 생략
  const run = () => search({ fromYear: 2023, companies: normalize([{ name: 'IBM' }]), dataset: { name: 'X', url: 'https://arxiv.org/abs/2307.16648' }, apiKey: '', log() {}, progress() {} });
  try {
    globalThis.fetch = async (u, o) => { if (o?.mode === 'no-cors') return new Response(''); throw new TypeError('Failed to fetch'); };
    await assert.rejects(run(), /rate-limiting/);
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    await assert.rejects(run(), /Cannot reach Semantic Scholar/);
  } finally { globalThis.setTimeout = origT; globalThis.fetch = origF; }
});
