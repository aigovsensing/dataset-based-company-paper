import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { L } from './lib/i18n.js';
import { loadCompanies, updateCompanies } from './lib/companies.js';
import { runSearch, DEFAULT_DATASET } from './lib/search.js';
import { createCache } from './docs/cache.js';
import { fileStore } from './lib/cache-store.js';
import { EVIDENCE_VERSION } from './docs/evidence.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, 'public') + path.sep;
const PORT = Number(process.env.PORT ?? 3000);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };
const jobs = new Map(); // id → { job: 화면에 보내는 상태, ctl: 취소용 AbortController }
const MAX_RUNNING = Number(process.env.MAX_SEARCHES) || 5; // 동시에 도는 검색 수
const KEEP_JOB_MS = 3600000; // 끝난 검색 결과를 메모리에 두는 시간
const store = fileStore(process.env.CACHE_FILE || path.join(__dirname, '.cache', 'papers.json'));
const cache = createCache(store);

const send = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
};
const readBody = (req) => new Promise((resolve, reject) => {
  let s = '';
  req.setEncoding('utf8'); // 한글이 조각 경계에서 깨지지 않게
  req.on('data', (c) => { if (s.length > 1e6) return; s += c; if (s.length > 1e6) reject(new Error('too large')); });
  req.on('error', reject);
  req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(e); } });
});

async function api(req, res, url) {
  const p = url.pathname;
  if (req.method === 'GET' && p === '/api/config') {
    const year = new Date().getFullYear();
    return send(res, 200, { currentYear: year, defaultFromYear: year - 3, rules: EVIDENCE_VERSION, dataset: DEFAULT_DATASET });
  }
  if (p === '/api/companies') {
    if (req.method === 'GET') return send(res, 200, await loadCompanies());
    if (req.method === 'PUT') { const { companies } = await readBody(req); return send(res, 200, await updateCompanies(() => companies)); } // 전체 교체
    if (req.method === 'POST') { // 추가
      const c = await readBody(req);
      return send(res, 200, await updateCompanies((list) => [...list, c]));
    }
  }
  const m = p.match(/^\/api\/companies\/(.+)$/);
  if (m) {
    const name = decodeURIComponent(m[1]);
    if (!(await loadCompanies()).some((c) => c.name === name)) return send(res, 404, { error: L('회사를 찾을 수 없습니다.', 'Company not found.') });
    if (req.method === 'DELETE') return send(res, 200, await updateCompanies((list) => list.filter((c) => c.name !== name)));
    if (req.method === 'PUT') { // 수정
      const upd = await readBody(req);
      return send(res, 200, await updateCompanies((list) => list.map((c) => (c.name === name ? upd : c))));
    }
  }
  if (req.method === 'DELETE' && p === '/api/cache') { await cache.clear(); return send(res, 200, { ok: true }); }
  if (req.method === 'POST' && p === '/api/search') {
    const b = await readBody(req);
    const fromYear = Number(b.fromYear);
    if (!Number.isInteger(fromYear) || fromYear < 2000 || fromYear > new Date().getFullYear()) return send(res, 400, { error: L('올바른 시작 연도를 입력하세요.', 'Please enter a valid start year.') });
    const all = await loadCompanies();
    const selected = Array.isArray(b.companies) ? all.filter((c) => b.companies.includes(c.name)) : all;
    if (!selected.length) return send(res, 400, { error: L('검색할 회사를 1개 이상 선택하세요.', 'Select at least one company to search.') });
    const d = b.dataset || {};
    const ds = { name: String(d.name || '').trim(), url: String(d.url || '').trim(), refArxiv: String(d.refArxiv || '').trim(), keywords: d.keywords || '' };
    if (!ds.name || !ds.url) return send(res, 400, { error: L('데이터셋 명칭과 URL 은 필수 입력입니다.', 'Dataset name and URL are required.') });
    if ([...jobs.values()].filter((x) => x.job.status === 'running').length >= MAX_RUNNING) return send(res, 429, { error: L(`동시에 ${MAX_RUNNING}개까지만 검색할 수 있습니다. 진행 중인 검색이 끝난 뒤 다시 시도하세요.`, `Only ${MAX_RUNNING} searches can run at the same time. Try again when one finishes.`) });
    const id = randomUUID();
    const job = { status: 'running', logs: [], percent: 0, result: null, error: null };
    const ctl = new AbortController();
    jobs.set(id, { job, ctl });
    runSearch({ fromYear, companies: selected, dataset: ds }, (m) => job.logs.push(m), (p) => { job.percent = p; }, { signal: ctl.signal, partial: (r) => { job.result = r; }, cache })
      .then((r) => { job.result = r; job.status = r.cancelled ? 'cancelled' : 'done'; })
      .catch((e) => { if (ctl.signal.aborted) { job.result = null; job.status = 'cancelled'; return; } job.error = e.i18n || e.message; job.status = 'error'; })
      .finally(() => setTimeout(() => jobs.delete(id), KEEP_JOB_MS).unref());
    return send(res, 202, { jobId: id });
  }
  const j = p.match(/^\/api\/jobs\/([\w-]+)$/);
  if (j && (req.method === 'GET' || req.method === 'DELETE')) {
    const e = jobs.get(j[1]);
    if (!e) return send(res, 404, { error: 'job not found' });
    if (req.method === 'DELETE') e.ctl.abort(); // 검색 취소: 그때까지의 결과는 job.result 로 받는다
    return send(res, 200, e.job);
  }
  send(res, 404, { error: 'not found' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost'); // '//' 같은 잘못된 주소는 예외를 던지므로 try 안에서 처리한다
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    const file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!file.startsWith(PUBLIC)) return send(res, 403, { error: 'forbidden' });
    const data = await fs.readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    if (res.headersSent) return res.end();
    if (e.code === 'ENOENT' || e.code === 'EISDIR') return send(res, 404, { error: 'not found' });
    send(res, 400, { error: e.i18n || e.message });
  }
});

// Node 의 fetch 는 HTTPS_PROXY 를 기본으로 쓰지 않고, 이를 켜는 NODE_USE_ENV_PROXY 는 시작할 때만 읽는다.
// 프록시 환경이면 해당 변수를 넣어 자기 자신을 한 번 다시 실행한다 (Node 22.21+ / 24.5+ 에서 적용, 그 외 버전은 무시).
const hasProxy = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy'].some((k) => process.env[k]);
if (hasProxy && process.env.NODE_USE_ENV_PROXY === undefined) {
  const child = spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' } });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
  child.on('exit', (code) => process.exit(code ?? 0));
} else {
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `포트 ${PORT} 를 이미 사용 중입니다. 다른 포트로 실행하세요 / Port ${PORT} is in use. Try: PORT=${PORT + 1} npm start` : e.message);
    process.exit(1);
  });
  let closing = false;
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { if (closing) return; closing = true; await store.close(); process.exit(0); }); // 조회한 정보를 저장하고 끝낸다
  server.listen(PORT, () => console.log(`http://localhost:${server.address().port}`));
}
