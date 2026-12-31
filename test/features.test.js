import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { rootPath } from '../scripts/sync-shared.js';
import { toQuery, fromQuery, createConditions } from '../docs/conditions.js';
import { pickAffiliation } from '../docs/affiliation.js';
import { search, normalize } from '../docs/lib.js';
import { runSearch } from '../lib/search.js';

const read = (p) => readFileSync(rootPath(p), 'utf8');
/** 저장소를 공유하는 브라우저 탭 하나를 흉내 낸다 */
function openTab(mem = new Map(), { full = () => false } = {}) {
  const localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => { if (full()) throw new Error('QuotaExceededError'); mem.set(k, v); } };
  const window = { localStorage };
  const ctx = vm.createContext({ window, localStorage, URL, navigator: { language: 'ko' }, document: { documentElement: { dataset: {} }, querySelectorAll: () => [], addEventListener() {} } });
  vm.runInContext(read('docs/i18n.js'), ctx); vm.runInContext(read('docs/results-ui.js'), ctx);
  return window.RESULTS_UI;
}
const paper = (n, o = {}) => ({ title: `Paper ${n}`, year: 2024, companies: ['IBM'], url: `https://arxiv.org/abs/2401.0000${n}`, arxivId: `2401.0000${n}`, dataset: 'D', venueInfo: { abbr: 'arXiv', name: 'arXiv', official: false }, evidence: { level: 'mentioned', snippets: [], mentions: 1 }, ...o });

test('조건 링크는 조건을 그대로 되살리고 API 키는 담지 않는다', () => {
  const values = { dsName: 'Foo & Bar (FB)', dsUrl: 'https://x.org/?a=1&b=2', dsRef: '', fromYear: '2022', apiKey: 'SECRET' };
  const q = toQuery(values, ['A, Inc.', 'B'], ['A, Inc.', 'B', 'C']);
  assert.doesNotMatch(q, /SECRET/);
  const r = fromQuery(`?${q}`);
  assert.equal(r.values.dsName, values.dsName); assert.equal(r.values.dsUrl, values.dsUrl); assert.equal(r.values.fromYear, '2022');
  assert.deepEqual(r.companies, ['A, Inc.', 'B']);
  assert.equal(fromQuery(`?${toQuery(values, ['A'], ['A'])}`).companies, null); // 전체 선택
  assert.deepEqual(fromQuery(`?${toQuery(values, [], ['A'])}`).companies, []); // 전체 해제
  assert.equal(fromQuery('?utm=1'), null);
  assert.equal('fromYear' in fromQuery('?ds=X&from=abc').values, false);
});

test('검색 조건을 기억하되 기본 연도와 새로 추가된 회사는 따라간다', () => {
  const mem = new Map(), els = {};
  const open = (year, names) => {
    for (const [id, v] of [['dsName', 'Base'], ['dsUrl', 'u'], ['dsRef', ''], ['fromYear', year]]) els[id] = { value: v };
    globalThis.document = { getElementById: (id) => els[id] ?? null };
    let on = new Set(names);
    return { on: () => [...on], pick: (x) => { on = new Set(x); }, c: createConditions({ all: () => names, selected: () => on, select: (x) => { on = new Set(x); }, storage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) } }) };
  };
  try {
    const a = open('2023', ['A', 'B']); els.dsName.value = 'Mine'; a.pick(['A']); a.c.save();
    const b = open('2024', ['A', 'B', 'New']); assert.equal(b.c.restore('').from, 'saved');
    assert.equal(els.dsName.value, 'Mine'); assert.equal(els.fromYear.value, '2024'); assert.deepEqual(b.on(), ['A', 'New']);
    b.c.reset(); assert.equal(els.dsName.value, 'Base'); assert.deepEqual(b.on(), ['A', 'B', 'New']); assert.equal(b.c.restore('').from, '');
    assert.deepEqual(b.c.restore('?ds=Q&co=B&co=Zed'), { from: 'link', missing: ['Zed'] }); assert.deepEqual(b.on(), ['B']);
    mem.set('conditions', '{broken'); assert.equal(b.c.restore('').from, '');
  } finally { delete globalThis.document; }
});

test('검토 내용을 내보내고 다른 브라우저에서 합칠 수 있다 (나중에 저장한 쪽 유지)', () => {
  const a = openTab(), b = openTab(); const [p1, p2] = [paper(1), paper(2)];
  a.setReview(p1, { status: 'ok', note: 'old' }); a.setReview(p2, { status: 'no' });
  const file = JSON.parse(a.exportReviews()); for (const v of Object.values(file.reviews)) v.at = 1000;
  b.setReview(p1, { status: 'no', note: 'newer' });
  assert.deepEqual({ ...b.importReviews(JSON.stringify(file)) }, { added: 1, updated: 0, kept: 1, saved: true });
  assert.equal(b.getReview(p1).note, 'newer'); assert.equal(b.getReview(p2).status, 'no');
  for (const v of Object.values(file.reviews)) v.at = Date.now() + 1000;
  assert.equal(b.importReviews(JSON.stringify(file)).updated, 2); assert.equal(b.getReview(p1).note, 'old');
  for (const bad of ['', '[]', '{"reviews":{}}', '[{"name":"IBM"}]']) assert.throws(() => b.importReviews(bad), /파일이 아닙니다/);
  assert.equal(b.importReviews('{"type":"paper-reviews","reviews":{"__proto__":{"status":"ok"},"x":{"status":"ok"},"D|arxiv:1":{"status":"<b>"}}}').added, 0);
});

test('두 탭에서 번갈아 검토해도 서로 지우지 않고, 저장 실패는 알려 준다', () => {
  const mem = new Map(); let isFull = false;
  const a = openTab(mem, { full: () => isFull }), b = openTab(mem); const [p1, p2, p3] = [1, 2, 3].map((n) => paper(n));
  a.setReview(p1, { status: 'ok' }); b.setReview(p2, { status: 'no' }); a.setReview(p3, { note: 'n' });
  assert.equal(Object.keys(JSON.parse(mem.get('reviews'))).length, 3);
  isFull = true; assert.equal(a.setReview(p1, { note: 'kept' }), false); assert.equal(a.getReview(p1).note, 'kept');
  isFull = false; assert.equal(a.setReview(p2, { note: 'x' }), true); assert.match(mem.get('reviews'), /kept/);
});

test('정렬은 같은 값끼리 최신순을 유지하고 원본을 바꾸지 않는다', () => {
  const ui = openTab(), ev = (level) => ({ level, snippets: [], mentions: 0 });
  const list = [paper(1, { evidence: ev('none'), companies: ['Z'] }), paper(2, { evidence: ev('used') }), paper(3, { evidence: null }), paper(4, { evidence: ev('used'), venueInfo: { abbr: 'ACL', name: 'ACL', official: true } })];
  const order = (by) => ui.sortResults(list, by).map((r) => r.arxivId.slice(-1)).join('');
  assert.deepEqual(['', 'usage', 'company', 'venue'].map(order), ['1234', '2431', '2341', '4123']); assert.equal(order(''), '1234');
  assert.deepEqual({ ...ui.counts(list) }, { used: 2, ok: 0, todo: 4 });
  assert.equal(list.filter((r) => ui.matches(r, { usage: 'unknown' })).length, 1); assert.equal(list.filter((r) => ui.matches(r, { official: true, query: 'acl PAPER' })).length, 1);
});

test('CSV 는 엑셀 수식으로 실행될 값을 글자로 바꾼다', () => {
  const ui = openTab(); assert.match(ui.csv([paper(1, { title: '=HYPERLINK("http://x")' })]), /"'=HYPERLINK\(""http/);
});

test('제출 자료에는 확인한 논문만, 메모 없이, 안전한 링크로 들어간다', () => {
  const ui = openTab(), list = [paper(1), paper(2, { title: '<img src=x>', url: 'javascript:alert(1)', arxivId: null, doi: '10.1/x', evidence: { level: 'used', snippets: ['We use D.'], mentions: 1 } }), paper(3)];
  assert.equal(ui.submission(list), '');
  ui.setReview(list[0], { status: 'ok', note: '비공개 메모' }); ui.setReview(list[1], { status: 'ok' }); ui.setReview(list[2], { status: 'no' });
  const html = ui.submission(list, { date: '2026-01-02', fromYear: 2023, reference: { title: 'Ref', arxiv: '2210.07316' } });
  assert.match(html, /논문 2건/); assert.match(html, /We use D\./); assert.match(html, /2210\.07316/); assert.match(html, /공식적인 학술대회가 아닙니다/);
  assert.doesNotMatch(html, /비공개 메모|Paper 3|<img|href="javascript|undefined/);
});

test('일시적 실패는 "소속 없음"과 구분해 센다 (정적·서버 동일)', async () => {
  assert.equal(pickAffiliation(null, ''), ''); assert.equal(pickAffiliation(undefined, ''), undefined); assert.equal(pickAffiliation(null, undefined), undefined); assert.equal(pickAffiliation(undefined, 'IBM'), 'IBM');
  const orig = globalThis.fetch, setT = globalThis.setTimeout;
  globalThis.setTimeout = (f, ms, ...a) => setT(f, Math.min(ms, 5), ...a); // 재시도 대기를 줄인다
  let down = true;
  globalThis.fetch = async (u) => {
    const url = String(u), json = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
    if (url.includes('api.openalex.org')) return url.includes('/doi:10.1') ? json({ authorships: [] }) : new Response('Insufficient budget', { status: 429 });
    if (url.includes('/citations')) return json({ data: [['1', { ArXiv: '2401.00001' }], ['2', { DOI: '10.1/none' }]].map(([n, externalIds]) => ({ citingPaper: { paperId: n, title: `P${n}`, year: 2024, externalIds } })) });
    if (url.includes('arxiv.org/html')) { if (down) throw new TypeError('fetch failed'); return new Response(`<div>arXiv:2401.00001v1 [cs.CL]</div><p>IBM Research</p><h6>Abstract</h6><p>${'x '.repeat(900)}</p><p>We evaluate our model on the FooBench benchmark.</p>`); }
    return json({}, 404);
  };
  try {
    const dataset = { name: 'FooBench', url: 'https://arxiv.org/abs/2307.00001' }, companies = normalize([{ name: 'IBM' }]);
    for (const run of [(cache) => search({ fromYear: 2023, companies, dataset, cache }), (cache) => runSearch({ fromYear: 2023, companies, dataset }, undefined, undefined, { cache })]) {
      const { createCache, memoryStore } = await import('../docs/cache.js'); const cache = createCache(memoryStore());
      down = true; let r = await run(cache); assert.deepEqual([r.results.length, r.skipped, r.failed], [0, 1, 1]);
      down = false; r = await run(cache); assert.deepEqual([r.results.length, r.skipped, r.failed], [1, 1, 0]); assert.equal(r.results[0].evidence.level, 'used');
    }
  } finally { globalThis.fetch = orig; globalThis.setTimeout = setT; }
});
