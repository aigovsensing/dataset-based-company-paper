// 정적 버전(docs/)과 서버 버전(server.js)에 같은 사용 시나리오를 실제 Chrome 으로 실행한다.  npm run e2e (static.e2e.js, server.e2e.js 가 이 파일을 불러 동시에 돈다)
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromePath, launch, until } from './browser.js';
import { respond } from './fixtures.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };

export async function startStatic() {
  const srv = http.createServer((req, res) => {
    try { const f = path.join(ROOT, 'docs', req.url.split('?')[0].replace(/\/$/, '/index.html')); res.setHeader('Content-Type', MIME[path.extname(f)] || 'text/plain'); res.end(readFileSync(f)); }
    catch { res.statusCode = 404; res.end(); }
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${srv.address().port}/`, stop: () => { srv.closeAllConnections(); srv.close(); } };
}
export async function startServer() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'e2e-server-'));
  copyFileSync(path.join(ROOT, 'data/major-company-list.json'), path.join(dir, 'companies.json')); // 저장소의 회사 목록을 건드리지 않게 사본 사용
  const proc = spawn(process.execPath, ['--import', './test/e2e/mock-fetch.js', 'server.js'], { cwd: ROOT, env: { ...process.env, PORT: '0', NODE_USE_ENV_PROXY: '0', COMPANY_FILE: path.join(dir, 'companies.json'), CACHE_FILE: path.join(dir, 'cache.json') } });
  const gone = new Promise((r) => proc.on('exit', r));
  let out = ''; proc.stdout.on('data', (d) => { out += d; }); proc.stderr.on('data', (d) => { out += d; });
  const url = await until('server start', () => out.match(/http:\/\/localhost:\d+/)?.[0]);
  return { url: url.replace('localhost', '127.0.0.1') + '/', output: () => out, stop: async () => { proc.kill(); await gone; rmSync(dir, { recursive: true, force: true }); } };
}

export function scenarios(name, start) {
  if (!chromePath()) { test('Chrome 이 없어 E2E 를 실행할 수 없습니다 (CHROME_PATH 로 지정)', () => assert.fail('Chrome not found')); return; }
  let site, b;
  const status = () => b.ev(`document.getElementById('status').textContent`);
  const count = () => b.ev(`document.querySelectorAll('#rows [data-copy]').length`);
  const set = (id, v) => b.ev(`(() => { const e = document.getElementById('${id}'); if (e.type === 'checkbox') e.checked = ${JSON.stringify(v)}; else e.value = ${JSON.stringify(v)}; for (const n of ['input', 'change']) e.dispatchEvent(new Event(n, { bubbles: true })); })()`);
  const click = (id) => b.ev(`document.getElementById('${id}').click()`);
  const fill = async (ref = '2307.00001') => { await set('dsName', 'FooBench'); await set('dsUrl', `https://arxiv.org/abs/${ref}`); await set('dsRef', ''); await set('fromYear', '2023'); };
  const searchAll = async (ref) => { await fill(ref); await click('go'); await until('search done', async () => /^(완료|Done)/.test(await status())); };
  const row = (title) => b.ev(`[...document.querySelectorAll('#rows tr')].find((r) => r.textContent.includes(${JSON.stringify(title)}))?.innerText ?? null`);

  before(async () => { site = await start(); b = await launch({ respond: name === 'static' ? respond : undefined }); await b.open(site.url); await b.ev(`document.querySelector('[data-lang=ko]').click()`); });
  after(async () => { await b?.close(); await site?.stop(); });
  afterEach(async (t) => {
    const dir = process.env.E2E_ARTIFACTS;
    if (t.passed !== false || !dir) return;
    mkdirSync(dir, { recursive: true });
    // Actions 가 다음 단계에서 이 파일을 출력해, 로그인하지 않아도 요약 화면에서 원인이 보이게 한다
    appendFileSync(path.join(dir, 'errors.txt'), `::error title=E2E ${name}::${t.name}%0A${String(t.error?.cause?.message ?? t.error?.message ?? '').slice(0, 1500).replace(/\r?\n/g, '%0A')}\n`);
    if (b) writeFileSync(path.join(dir, `${name}-${t.name.replace(/[^\p{L}\p{N}]+/gu, '_')}.png`), await b.screenshot());
  });
  const it = (title, fn) => test(`${name}: ${title}`, { timeout: 60000 }, fn);

  it('필수 항목이 비면 안내하고 검색하지 않는다', async () => {
    await set('dsName', ''); await click('go');
    assert.match(await status(), /필수 항목/);
  });

  it('검색하면 회사 논문만 최신순으로, 활용 판정과 함께 보여 준다', async () => {
    await searchAll();
    assert.match(await b.ev(`document.getElementById('resCount').textContent`), /28건/); // NVIDIA, IBM, Google, Amazon + MS 24
    assert.equal(await count(), 20); // 페이지당 20
    assert.match(await b.ev(`document.querySelector('#rows tr').innerText`), /Alpha Embeddings/);
    assert.match(await row('Alpha'), /활용 문구 후보/); assert.match(await row('Beta'), /언급만/); assert.match(await row('Gamma'), /본문에 언급 없음/); assert.match(await row('Epsilon'), /Amazon[\s\S]*원문 자동 확인 불가/);
    assert.equal(await row('Delta'), null);
    assert.equal(await b.ev(`document.querySelectorAll('#rows b').length`), 0); // 제목의 HTML 은 글자로만 표시
    assert.equal(await b.ev(`document.getElementById('stop').hidden`), true);
  });

  it('거르기·찾기·페이지 이동이 동작한다', async () => {
    await b.ev(`document.querySelector('[data-page="2"]').click()`); assert.equal(await count(), 8);
    await set('pageSize', '100'); assert.equal(await count(), 28);
    await set('fUsage', 'used'); assert.equal(await count(), 25); await set('fUsage', '');
    await set('onlyOfficial', true); assert.equal(await count(), 2); await set('onlyOfficial', false);
    await set('q', 'beta ibm'); await until('text filter', async () => (await count()) === 1); await click('qClear'); assert.equal(await count(), 28);
  });

  it('복사 문구는 활용 문장이 있는 논문에만 활용을 단정한다', async () => {
    const copy = (title) => b.ev(`(async () => { let c; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (x) => { c = x; } } }); [...document.querySelectorAll('#rows tr')].find((r) => r.textContent.includes('${title}')).querySelector('[data-copy]').click(); await new Promise((r) => setTimeout(r, 50)); return c; })()`);
    assert.match(await copy('Alpha'), /활용했음을 명시함[\s\S]*We evaluate our model on the FooBench/); assert.match(await copy('Beta'), /확인 후 기재/);
  });

  it('검토 상태와 메모는 새로고침 뒤에도 남는다', async () => {
    await b.ev(`(() => { const r = [...document.querySelectorAll('#rows tr')].find((x) => x.textContent.includes('Beta')); const s = r.querySelector('[data-review]'); s.value = 'ok'; s.dispatchEvent(new Event('change', { bubbles: true })); const n = r.querySelector('[data-note]'); n.value = '확인 메모'; n.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await b.open(site.url); await searchAll();
    await set('fReview', 'ok'); assert.equal(await count(), 1);
    assert.equal(await b.ev(`document.querySelector('[data-note]').value`), '확인 메모'); await set('fReview', '');
  });

  it('다시 검색하면 저장된 정보를 재사용한다', async () => {
    b.external.length = 0; await searchAll();
    assert.match(await b.ev(`document.getElementById('log').textContent`), /재사용했습니다/);
    assert.deepEqual(b.external.filter((u) => /arxiv\.org|semanticscholar/.test(u)), []);
  });

  it('검색 중에 중간 결과를 보여 주고, 취소하면 그때까지의 결과가 남는다', async () => {
    await fill('2307.00002'); await click('go');
    await until('live rows', async () => (await count()) === 3 && /검색 중/.test(await b.ev(`document.getElementById('meta').textContent`)));
    assert.equal(await b.ev(`document.getElementById('stop').hidden`), false);
    await click('stop'); await until('cancelled', async () => /취소했습니다/.test(await status()));
    assert.equal(await count(), 3); assert.match(await b.ev(`document.getElementById('meta').textContent`), /일부만 조회/);
    assert.equal(await b.ev(`document.getElementById('go').disabled`), false);
  });

  it('기준 논문을 찾을 수 없으면 이유를 알려 주고 다시 검색할 수 있다', async () => {
    await fill('2307.00404'); await click('go');
    await until('error', async () => /오류/.test(await status())); assert.match(await status(), /찾지 못했습니다/);
    await searchAll(); assert.ok(await count() > 0);
  });

  it('언어를 바꾸면 결과까지 바뀐다', async () => {
    await b.ev(`document.querySelector('[data-lang=en]').click()`);
    assert.match(await row('Alpha'), /Possible usage statement/); assert.equal(await status(), 'Done');
    assert.equal(await b.ev(`document.body.innerText.match(/\\b(undefined|NaN|\\[object Object\\])\\b/)?.[0] ?? ''`), '');
    await b.ev(`document.querySelector('[data-lang=ko]').click()`);
  });

  it('회사를 추가·수정·삭제할 수 있다', async () => {
    const chips = () => b.ev(`[...document.querySelectorAll('.chip')].map((c) => c.innerText.trim().split(/\\s/)[0])`);
    const submit = () => b.ev(`document.getElementById('compForm').requestSubmit()`);
    await set('cName', 'TestCo'); await set('cAliases', 'Test Corp'); await submit(); await until('added', async () => (await chips()).includes('TestCo'));
    await b.ev(`document.querySelector('[data-edit=TestCo]').click()`); await set('cName', 'TestCo2'); await submit(); await until('edited', async () => (await chips()).includes('TestCo2') && !(await chips()).includes('TestCo'));
    await b.ev(`document.querySelector('[data-del=TestCo2]').click()`); await until('deleted', async () => !(await chips()).includes('TestCo2'));
  });

  // 내려받기를 가로채 파일 이름과 내용을 돌려준다
  const download = (id) => b.ev(`(async () => { let blob, name; const mk = URL.createObjectURL, ck = HTMLAnchorElement.prototype.click; URL.createObjectURL = (x) => { blob = x; return 'blob:x'; }; HTMLAnchorElement.prototype.click = function () { name = this.download; }; document.getElementById('${id}').click(); URL.createObjectURL = mk; HTMLAnchorElement.prototype.click = ck; return blob ? { name, text: await blob.text() } : null; })()`);
  const toast = () => b.ev(`document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent`);
  const review = (title, v) => b.ev(`(() => { const s = [...document.querySelectorAll('#rows tr')].find((x) => x.textContent.includes('${title}')).querySelector('[data-review]'); s.value = '${v}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const val = (id) => b.ev(`document.getElementById('${id}').value`);
  const upload = (text) => b.ev(`(() => { const d = new DataTransfer(); d.items.add(new File([${JSON.stringify(text)}], 'r.json')); const f = document.getElementById('revFile'); f.files = d.files; f.dispatchEvent(new Event('change')); })()`);

  it('다시 열면 지난 조건과 마지막 결과를 바로 보여 준다', async () => {
    await searchAll(); await b.open(site.url);
    await until('saved results', async () => /저장된 결과/.test(await b.ev(`document.getElementById('meta').textContent`)));
    assert.equal(await val('dsName'), 'FooBench'); assert.equal(await count(), 20); assert.match(await status(), /에 조회한 결과/);
  });

  it('정렬을 바꿀 수 있다', async () => {
    const top = () => b.ev(`document.querySelector('#rows tr').innerText`);
    await set('fSort', 'company'); assert.match(await top(), /Amazon/); await set('fSort', 'venue'); assert.match(await top(), /Alpha|Epsilon/); await set('fSort', ''); assert.match(await top(), /Alpha/);
  });

  it('활용 확인한 논문만 제출 자료로 저장한다', async () => {
    await review('Beta', ''); assert.equal(await download('doc'), null); assert.match(await toast(), /표시한 논문이 없습니다/);
    await review('Alpha', 'ok'); assert.match(await b.ev(`document.getElementById('summary').textContent`), /확인됨 1건/);
    const f = await download('doc'); assert.match(f.name, /^submission-.*\.html$/); assert.match(f.text, /Alpha Embeddings/); assert.doesNotMatch(f.text, /Beta|Gamma/);
    assert.match((await download('csv')).text, /Alpha Embeddings/);
  });

  it('검토 내용을 내보냈다가 지운 뒤 다시 가져온다', async () => {
    const f = await download('revExp'); assert.match(f.text, /2406\.00001/);
    await b.ev(`localStorage.removeItem('reviews')`); await b.open(site.url); await until('rows', async () => (await count()) > 0);
    await set('fReview', 'ok'); assert.equal(await count(), 0);
    await upload(f.text); await until('merged', async () => /합쳤습니다/.test(await toast())); assert.equal(await count(), 1); await set('fReview', '');
    await upload('{"a":1}'); await until('rejected', async () => /파일이 아닙니다/.test(await toast()));
  });

  it('클립보드 기능이 없어도 복사된다 (http 로 연 서버 버전)', async () => {
    const text = await b.ev(`(async () => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }); let c; document.execCommand = () => { c = document.activeElement.value; return true; }; document.querySelector('[data-copy]').click(); await new Promise((r) => setTimeout(r, 50)); return c; })()`);
    assert.match(text, /Alpha Embeddings/);
  });

  it('조건 링크를 열면 조건만 채우고 검색은 시작하지 않는다', async () => {
    await click('selNone'); await b.ev(`document.querySelector('[data-n=IBM]').click()`); await set('dsName', 'Linked & Shared');
    const link = await b.ev(`(async () => { let c; document.execCommand = () => { c = document.activeElement.value; return true; }; document.getElementById('share').click(); await new Promise((r) => setTimeout(r, 50)); return c; })()`);
    await b.open(site.url); assert.equal(await val('dsName'), 'FooBench');
    await b.open(link); assert.equal(await val('dsName'), 'Linked & Shared'); assert.match(await b.ev(`document.getElementById('compCount').textContent`), /^\(1\//);
    assert.match(await status(), /링크의 검색 조건/); assert.equal(await b.ev(`document.getElementById('resultCard').hidden`), true);
    await click('condReset'); assert.match(await val('dsName'), /MTEB/); assert.equal(await b.ev('location.search'), '');
    assert.match(await b.ev(`document.getElementById('compCount').textContent`), /^\((\d+)\/\1\)$/);
  });

  it('일시적 오류로 확인하지 못한 논문 수를 알리고 이어서 확인할 수 있다', async () => {
    await fill('2307.00003'); await click('go'); await until('done', async () => /^완료/.test(await status()), 40000);
    assert.equal(await b.ev(`document.getElementById('failed').hidden`), false); assert.match(await b.ev(`document.getElementById('failedMsg').textContent`), /1건/);
    await click('retry'); assert.match(await status(), /검색 중/); await until('stop button', () => b.ev(`!document.getElementById('stop').hidden`)); await click('stop'); await until('cancelled', async () => /취소/.test(await status()));
  });

  if (name === 'server') it('검색 중에 새로고침해도 이어서 보여 준다', async () => {
    await fill('2307.00002'); await click('go'); await until('live rows', async () => (await count()) === 3);
    await b.open(site.url); await until('resumed', async () => (await count()) === 3 && /검색 중/.test(await status()));
    await click('stop'); await until('cancelled', async () => /취소했습니다/.test(await status())); assert.equal(await count(), 3);
  });

  it('실행하는 동안 스크립트 오류와 예상 밖의 외부 요청이 없다', () => {
    assert.deepEqual(b.errors, []);
    if (name === 'server') assert.deepEqual(b.external, []);
  });
}
