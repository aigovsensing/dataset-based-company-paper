// server.js 를 실제로 띄워 잘못된 요청·동시 요청·종료에도 안정적인지 확인한다 (외부 요청은 고정 응답).
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { rootPath } from '../scripts/sync-shared.js';

async function start(env = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'server-test-')), file = (n) => path.join(dir, n);
  writeFileSync(file('companies.json'), '[{"name":"NVIDIA"}]');
  const proc = spawn(process.execPath, ['--import', './test/e2e/mock-fetch.js', 'server.js'], { cwd: rootPath('.'), env: { ...process.env, PORT: '0', NODE_USE_ENV_PROXY: '0', COMPANY_FILE: file('companies.json'), CACHE_FILE: file('cache.json'), ...env } });
  let out = ''; const exited = new Promise((r) => proc.on('exit', r));
  proc.stderr.on('data', (d) => { out += d; });
  const port = await Promise.race([exited.then(() => null), new Promise((r) => proc.stdout.on('data', (d) => { out += d; const m = out.match(/localhost:(\d+)/); if (m) r(Number(m[1])); }))]);
  const call = async (p, method = 'GET', body) => { const r = await fetch(`http://127.0.0.1:${port}${p}`, { method, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  const stop = async () => { proc.kill('SIGTERM'); const code = await exited; return code; };
  return { port, call, stop, exited, output: () => out, file, clean: () => rmSync(dir, { recursive: true, force: true }) };
}
const raw = (port, text) => new Promise((ok, no) => { const s = net.connect(port, '127.0.0.1', () => s.write(text)); let d = ''; s.on('data', (x) => { d += x; }); s.on('close', () => ok(d)); s.on('error', no); });
const search = (ref) => ({ fromYear: 2023, companies: ['NVIDIA'], dataset: { name: 'FooBench', url: `https://arxiv.org/abs/${ref}` } });

test('잘못된 요청을 받아도 서버가 죽지 않는다', async () => {
  const s = await start();
  try {
    for (const p of ['//', '/%', '/api/companies/%E0%A4%A', '/../server.js', '/../../etc/passwd', '/.']) assert.match(await raw(s.port, `GET ${p} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`), /^HTTP\/1\.1 (4\d\d|200)/, p);
    assert.doesNotMatch(await raw(s.port, 'GET /../server.js HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'), /createServer/);
    assert.equal((await s.call('/api/search', 'POST', { fromYear: 'x' })).status, 400);
    assert.equal((await s.call('/api/companies', 'PUT', {})).status, 400);
    assert.equal((await s.call('/api/companies')).body.length, 1);
  } finally { await s.stop(); s.clean(); }
});

test('회사를 동시에 추가해도 모두 저장된다', async () => {
  const s = await start();
  try {
    await Promise.all(Array.from({ length: 15 }, (_, i) => s.call('/api/companies', 'POST', { name: `Co${i}` })));
    assert.equal((await s.call('/api/companies')).body.length, 16);
    assert.equal(JSON.parse(readFileSync(s.file('companies.json'), 'utf8')).length, 16);
  } finally { await s.stop(); s.clean(); }
});

test('동시에 도는 검색 수를 제한하고, 취소하면 다시 받는다', async () => {
  const s = await start({ MAX_SEARCHES: '1' });
  try {
    const { body } = await s.call('/api/search', 'POST', search('2307.00002')); // 응답 없는 논문이 있어 끝나지 않는 검색
    const no = await s.call('/api/search', 'POST', search('2307.00001')); assert.equal(no.status, 429); assert.match(no.body.error.ko, /1개까지만/);
    await s.call(`/api/jobs/${body.jobId}`, 'DELETE'); await new Promise((r) => setTimeout(r, 50));
    assert.equal((await s.call('/api/search', 'POST', search('2307.00001'))).status, 202);
  } finally { await s.stop(); s.clean(); }
});

test('종료 신호를 받으면 조회한 정보를 저장하고 정상 종료한다', { skip: process.platform === 'win32' }, async () => {
  const s = await start();
  try {
    const { body } = await s.call('/api/search', 'POST', search('2307.00001'));
    for (let i = 0; i < 100 && (await s.call(`/api/jobs/${body.jobId}`)).body.status === 'running'; i++) await new Promise((r) => setTimeout(r, 30));
    assert.equal(await s.stop(), 0);
    assert.ok(existsSync(s.file('cache.json'))); assert.ok(JSON.parse(readFileSync(s.file('cache.json'), 'utf8'))['h2:2406.00001']);
  } finally { s.clean(); }
});

test('포트가 이미 쓰이고 있으면 이유를 알리고 끝난다', async () => {
  const busy = net.createServer(); await new Promise((r) => busy.listen(0, r));
  const s = await start({ PORT: String(busy.address().port) });
  try { assert.equal(s.port, null); assert.equal(await s.exited, 1); assert.match(s.output(), /이미 사용 중/); } finally { busy.close(); s.clean(); }
});
