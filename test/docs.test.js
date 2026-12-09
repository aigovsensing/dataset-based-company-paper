import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, search, resolveReference } from '../docs/lib.js';
import * as web from '../docs/evidence.js';
import * as srv from '../lib/evidence.js';
import { resolveReference as srv_resolve } from '../lib/reference.js';

const arxivPage = (authors, body = '') => `<html><body><nav>Abstract</nav><div>arXiv:2401.00001v1 [cs.CL]</div><h1>T</h1>
<div class="ltx_authors">${authors}</div><div class="ltx_abstract"><h6>Abstract</h6><p>${'x'.repeat(2000)}.</p></div>${body}</body></html>`;

function mockFetch(handler) {
  const orig = globalThis.fetch;
  globalThis.fetch = async (url) => handler(String(url)) ?? new Response('{}', { status: 404 });
  return () => { globalThis.fetch = orig; };
}
const json = (o, status = 200) => new Response(JSON.stringify(o), { status });

test('docs/evidence.js 는 lib/evidence.js 와 같은 결과를 낸다', () => {
  const html = '<div>arXiv:2405.17428v2 [cs.CL]</div><div class="a">NVIDIA</div><h6>Abstract</h6><p>We evaluate on MTEB benchmark across 56 tasks in all.</p>';
  assert.equal(web.authorBlock(web.htmlToText(html)), srv.authorBlock(srv.htmlToText(html)));
  const t = srv.htmlToText(html);
  assert.deepEqual(web.extractEvidence(t, ['MTEB']), srv.extractEvidence(t, ['MTEB']));
});

test('OpenAlex 한도 소진 시 Semantic Scholar + arXiv 본문으로 자동 전환', async () => {
  const restore = mockFetch((url) => {
    if (url.includes('api.openalex.org')) return new Response('Insufficient budget', { status: 429 });
    if (url.includes('/citations')) return json({ data: [
      { citingPaper: { paperId: 'a', title: 'Good Paper', year: 2024, publicationDate: '2024-05-01', venue: 'ICLR', externalIds: { ArXiv: '2401.00001' } } },
      { citingPaper: { paperId: 'b', title: 'Other Paper', year: 2024, publicationDate: '2024-04-01', venue: '', externalIds: { ArXiv: '2401.00002' } } },
      { citingPaper: { paperId: 'c', title: 'No Arxiv', year: 2024, externalIds: {} } },
      { citingPaper: { paperId: 'd', title: 'Old', year: 2020, externalIds: { ArXiv: '2001.00001' } } },
    ] });
    if (url.endsWith('/2401.00001')) return new Response(arxivPage('Jane Doe, NVIDIA, Santa Clara', '<p>We evaluate our model on the full MTEB benchmark across 56 tasks.</p>'));
    if (url.endsWith('/2401.00002')) return new Response(arxivPage('John Roe, Some University'));
  });
  try {
    const logs = [];
    const r = await search({
      fromYear: 2023, companies: normalize([{ name: 'NVIDIA' }]),
      dataset: { name: 'MTEB (Massive Text Embedding Benchmark)', url: 'https://github.com/embeddings-benchmark/mteb', refArxiv: '2210.07316' },
      apiKey: '', log: (m) => logs.push(m), progress: () => {},
    });
    assert.equal(r.results.length, 1);
    assert.equal(r.results[0].title, 'Good Paper');
    assert.deepEqual(r.results[0].companies, ['NVIDIA']);
    assert.match(r.results[0].evidence.snippets[0], /56 tasks/);
    assert.equal(r.skipped, 1);
    assert.match(r.source.en, /Semantic Scholar/);
    assert.ok(logs.some((l) => /Switching to Semantic Scholar/.test(l.en)));
  } finally { restore(); }
});

test('기준 논문 ID 를 몰라도 OpenAlex 한도 소진 시 Semantic Scholar 제목 검색으로 찾는다', async () => {
  const restore = mockFetch((url) => {
    if (url.includes('api.openalex.org')) return new Response('Insufficient budget', { status: 429 });
    if (url.includes('search/match')) return json({ data: [{ title: 'FooBench: A Benchmark', externalIds: { ArXiv: '2301.11111' } }] });
  });
  try {
    const ds = await resolveReference({ name: 'FooBench', url: 'https://example.com/foobench' },
      (p, q) => `https://api.openalex.org${p}?${new URLSearchParams(q)}`, () => {});
    assert.equal(ds.refArxiv, '2301.11111');
  } finally { restore(); }
});

test('기준 논문 ID 입력은 URL·접두어·버전이 있어도 정규화된다 (docs/서버 동일)', async () => {
  for (const mod of [web, srv]) {
    for (const v of ['2307.16648', 'arXiv:2307.16648v2', 'https://arxiv.org/abs/2307.16648', 'https://arxiv.org/pdf/2307.16648v1.pdf', ' 2307.16648 ']) {
      assert.equal(mod.parseArxivId(v), '2307.16648', v);
    }
    assert.equal(mod.parseArxivId('not an id'), null);
  }
  const ds = await resolveReference({ name: 'X', url: 'https://example.com', refArxiv: 'https://arxiv.org/abs/2307.16648' }, () => '', () => {});
  assert.equal(ds.refArxiv, '2307.16648');
  await assert.rejects(resolveReference({ name: 'X', url: 'https://example.com', refArxiv: 'garbage' }, () => '', () => {}), /Invalid reference paper arXiv ID/);
});

test('기준 논문 ID 를 비워도 URL 에서 자동 인식 (huggingface.co/papers 등, docs/서버 동일)', async () => {
  for (const mod of [web, srv]) {
    assert.equal(mod.arxivFromUrl('https://huggingface.co/papers/2307.16648'), '2307.16648');
    assert.equal(mod.arxivFromUrl('https://www.alphaxiv.org/abs/2307.16648v2'), '2307.16648');
    assert.equal(mod.arxivFromUrl('https://arxiv.org/pdf/2307.16648v1.pdf'), '2307.16648');
    assert.equal(mod.arxivFromUrl('https://github.com/embeddings-benchmark/mteb'), null);
    assert.equal(mod.arxivFromUrl('https://example.com/v/9999.12345'), null); // 월(99) 이 유효하지 않으면 무시
  }
  const nop = () => '';
  const ds = await resolveReference({ name: 'LLMs4OL', url: 'https://huggingface.co/papers/2307.16648', refArxiv: '' }, nop, () => {});
  assert.equal(ds.refArxiv, '2307.16648');
  const ds2 = await srv_resolve({ name: 'LLMs4OL', url: 'https://huggingface.co/papers/2307.16648' });
  assert.equal(ds2.refArxiv, '2307.16648');
});

test('Hugging Face / GitHub 저장소 README 에서 기준 논문 탐색', async () => {
  for (const mod of [web, srv]) {
    assert.deepEqual(mod.readmeUrls('https://huggingface.co/datasets/mteb/banking77'), ['https://huggingface.co/datasets/mteb/banking77/raw/main/README.md']);
    assert.deepEqual(mod.readmeUrls('https://huggingface.co/org/model'), ['https://huggingface.co/org/model/raw/main/README.md']);
    assert.deepEqual(mod.readmeUrls('https://huggingface.co/papers/2307.16648'), []);
    assert.equal(mod.readmeUrls('https://github.com/a/b.git').length, 2);
    assert.equal(mod.mostMentionedArxiv('see arXiv:2210.07316 and https://arxiv.org/abs/2210.07316 and arXiv:2502.13595'), '2210.07316');
  }
  const restore = mockFetch((url) => url === 'https://huggingface.co/datasets/org/foo/raw/main/README.md' ? new Response('---\narxiv: x\n---\nCite https://arxiv.org/abs/2301.99999 and arXiv:2301.99999') : undefined);
  try {
    const ds = await resolveReference({ name: 'Foo', url: 'https://huggingface.co/datasets/org/foo' }, () => '', () => {});
    assert.equal(ds.refArxiv, '2301.99999');
  } finally { restore(); }
});
