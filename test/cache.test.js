import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { createCache, memoryStore } from '../docs/cache.js';
import { fileStore } from '../lib/cache-store.js';
import { createDoiLookup } from '../docs/affiliation.js';
import { fetchArxivHeader } from '../docs/evidence.js';
import { search, normalize } from '../docs/lib.js';
import { runSearch } from '../lib/search.js';

const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
async function withFetch(fn, body) { const orig = globalThis.fetch; globalThis.fetch = async (u) => fn(String(u)); try { return await body(); } finally { globalThis.fetch = orig; } }
async function noWait(body) { const orig = globalThis.setTimeout; globalThis.setTimeout = (f) => orig(f, 0); try { return await body(); } finally { globalThis.setTimeout = orig; } }

test('캐시: 만료, 빈 값의 짧은 보관, 일시적 실패(undefined) 미저장', async () => {
  let t = 0; const c = createCache(memoryStore(), { now: () => t }), day = 86400000;
  let n = 0; const load = (v) => () => { n++; return v; };
  assert.equal(await c.through('a', load('x')), 'x'); assert.equal(await c.through('a', load('y')), 'x'); assert.equal(n, 1); assert.equal(c.hits, 1);
  await c.through('none', load(null)); assert.equal(await c.get('none'), null);
  t = 4 * day; assert.equal(await c.get('none'), undefined); assert.equal(await c.get('a'), 'x');
  t = 31 * day; assert.equal(await c.get('a'), undefined);
  await c.through('fail', load(undefined)); assert.equal(await c.through('fail', load('ok')), 'ok');
  await assert.rejects(c.through('err', () => { throw new Error('boom'); }), /boom/);
  const broken = createCache({ get() { throw new Error('no idb'); }, put() { throw new Error('no idb'); } });
  assert.equal(await broken.through('a', load('v')), 'v'); // 저장소가 고장 나도 검색은 된다
});

test('서버 캐시 파일: 저장·재시작 후 읽기·지우기·깨진 파일', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cache-')), file = path.join(dir, 'sub', 'papers.json');
  try {
    const s = fileStore(file); await s.put('k', { v: '한글', exp: Date.now() + 1e6 }); await s.put('old', { v: 1, exp: 1 }); await s.flush();
    const again = fileStore(file); assert.equal((await again.get('k')).v, '한글'); assert.equal(await again.get('old'), undefined);
    await again.clear(); assert.equal(readFileSync(file, 'utf8'), '{}');
    writeFileSync(file, '{broken'); assert.equal(await fileStore(file).get('k'), undefined);
  } finally { rmSync(dir, { recursive: true }); }
});

test('일시적 실패는 "정보 없음"과 구분된다', () => noWait(async () => {
  await withFetch(() => json({}, 503), async () => {
    assert.equal(await fetchArxivHeader('2401.00001'), undefined);
    assert.equal(await createDoiLookup({ gap: 0, backoff: 0 })('10.1/a'), undefined);
  });
  await withFetch(() => json({}, 404), async () => {
    assert.equal(await fetchArxivHeader('2401.00001'), null);
    assert.equal(await createDoiLookup({ gap: 0, backoff: 0 })('10.1/a'), '');
  });
}));

// 정적 버전과 서버 버전에 같은 시나리오를 적용한다
const page = (who) => `<div>arXiv:2401.00001v1 [cs.CL]</div><div class="ltx_authors">${who}</div><div class="ltx_abstract"><h6>Abstract</h6><p>${'x'.repeat(2000)}.</p></div><p>We evaluate our model on the FooBench benchmark.</p>`;
const versions = {
  docs: (o) => search({ fromYear: 2023, companies: normalize([{ name: 'IBM' }]), dataset: { name: 'FooBench', url: 'https://arxiv.org/abs/2307.16648' }, apiKey: '', log() {}, progress() {}, ...o }),
  server: ({ log, ...o }) => runSearch({ fromYear: 2023, companies: normalize([{ name: 'IBM' }]), dataset: { name: 'FooBench', url: 'https://arxiv.org/abs/2307.16648' } }, log, undefined, o),
};
const site = (calls, slow) => (u) => {
  calls.push(u);
  if (u.includes('/citations')) return json({ data: [1, 2, 3].map((i) => ({ citingPaper: { paperId: `p${i}`, title: `Paper ${i}`, year: 2024, externalIds: i === 3 ? { DOI: '10.1/c' } : { ArXiv: `2401.0000${i}` } } })) });
  if (u.includes('works/doi:10.1%2Fc')) return json({ authorships: [{ raw_affiliation_strings: ['IBM Research'] }] });
  if (u.includes('openalex')) return new Response('Insufficient budget', { status: 429 });
  if (u.endsWith('2401.00001')) return new Response(page('Jane, IBM Research'));
  if (u.endsWith('2401.00002')) return slow ? new Promise(() => {}) : new Response(page('John, Some University'));
  return json({}, 404);
};
for (const [name, run] of Object.entries(versions)) {
  test(`${name}: 중간 결과를 알려 주고, 다시 검색하면 저장된 정보만 쓴다`, async () => {
    const cache = createCache(memoryStore()), parts = [], calls = [], logs = [];
    const strip = (r) => r.results.map((x) => [x.title, x.evidence?.level ?? null, x.pending]).sort();
    const first = await withFetch(site(calls), () => run({ cache, partial: (r) => parts.push(r) }));
    assert.deepEqual(strip(first), [['Paper 1', 'used', false], ['Paper 3', null, false]]);
    assert.ok(parts.length >= 2 && parts[0].results.length >= 1 && !first.cancelled);
    calls.length = 0;
    const second = await withFetch(site(calls), () => run({ cache, log: (m) => logs.push(m.en) }));
    assert.deepEqual(strip(second), strip(first)); assert.equal(second.scanned, 3);
    assert.deepEqual(calls.filter((u) => !/api\.openalex\.org\/works(\?|\/doi:10\.48550)/.test(u)), []);
    assert.ok(logs.some((l) => /Reused/.test(l)));
  });

  test(`${name}: 취소하면 응답 없는 요청을 기다리지 않고 그때까지의 결과를 준다`, async () => {
    const ctl = new AbortController(), parts = [];
    const r = await withFetch(site([], true), () => run({ signal: ctl.signal, partial: (p) => { parts.push(p); if (p.results.length === 2 && p.results.every((x) => !x.pending)) ctl.abort(); } }));
    assert.equal(r.cancelled, true); assert.equal(r.results.length, 2); assert.equal(r.scanned, 2);
    const n = parts.length; await new Promise((s) => setTimeout(s, 30)); assert.equal(parts.length, n);
    const early = new AbortController(); early.abort();
    const none = await withFetch(() => new Promise(() => {}), () => run({ signal: early.signal }));
    assert.ok(none.cancelled && none.results.length === 0);
  });
}

test('중간 결과 표시는 검토 메모를 입력하는 동안 미룬다', async () => {
  const src = (f) => readFileSync(new URL(`../docs/${f}`, import.meta.url), 'utf8');
  let blurred = 0; const field = { matches: () => true, blur() { blurred++; document.activeElement = null; } };
  const document = { activeElement: field, documentElement: { dataset: {} }, querySelectorAll: () => [], addEventListener() {} };
  const window = { document, localStorage: { getItem: () => null, setItem() {} } };
  const ctx = vm.createContext({ window, document, localStorage: window.localStorage, navigator: { language: 'ko' }, setTimeout, clearTimeout });
  vm.runInContext(src('i18n.js'), ctx); vm.runInContext(src('results-ui.js'), ctx);
  const shown = [], rows = { contains: (e) => e === field }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const u = window.RESULTS_UI.liveUpdater(rows, (r) => shown.push(r), 10);
  u.push(1); u.push(2); await wait(40); assert.deepEqual(shown, []);
  document.activeElement = null; await wait(40); assert.deepEqual(shown, [2]);
  document.activeElement = field; u.push(3); u.stop(); await wait(40); assert.deepEqual(shown, [2]); assert.equal(blurred, 1);
});
