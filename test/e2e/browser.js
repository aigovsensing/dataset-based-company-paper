// 의존성 없이 Chrome DevTools Protocol 로 브라우저를 조작한다 (Node 22+ 의 WebSocket 사용).
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const chromePath = () => [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => p && existsSync(p));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(what, f, ms = 15000) {
  const end = Date.now() + ms; let last;
  while (Date.now() < end) { try { last = await f(); if (last) return last; } catch (e) { last = e; } await sleep(50); }
  throw new Error(`timeout: ${what} (last: ${last?.message ?? JSON.stringify(last)})`);
}

export async function launch({ respond } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'e2e-chrome-'));
  // 샌드박스는 CI 의 일회용 가상머신에서만 끈다
  const proc = spawn(chromePath(), ['--headless=new', '--no-first-run', '--window-size=1400,1000', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--proxy-server=direct://', ...(process.env.CI ? ['--no-sandbox', '--disable-dev-shm-usage'] : []), 'about:blank'], { stdio: 'ignore' });
  const wsUrl = await until('Chrome start', () => { const [port, p] = readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n'); return p && `ws://127.0.0.1:${port}${p}`; }, 30000);
  const ws = new WebSocket(wsUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0, session; const waiting = new Map(), errors = [], external = [];
  const cmd = (method, params = {}) => new Promise((ok, no) => { waiting.set(++id, { ok, no, method }); ws.send(JSON.stringify({ id, method, params, sessionId: session })); });
  ws.onmessage = async ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); return m.error ? w.no(new Error(`${w.method}: ${m.error.message}`)) : w.ok(m.result); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Page.javascriptDialogOpening') cmd('Page.handleJavaScriptDialog', { accept: true });
    if (m.method === 'Fetch.requestPaused') {
      const { requestId, request } = m.params; external.push(request.url);
      const r = respond ? respond(request.url) : { status: 599, type: 'text/plain', body: 'unexpected external request' };
      if (r === 'hang') return;
      await sleep(20);
      cmd('Fetch.fulfillRequest', { requestId, responseCode: r.status, responseHeaders: [{ name: 'Content-Type', value: r.type }, { name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from(r.body).toString('base64') }).catch(() => {});
    }
  };
  const { targetInfos } = await cmd('Target.getTargets');
  session = (await cmd('Target.attachToTarget', { targetId: targetInfos.find((t) => t.type === 'page').targetId, flatten: true })).sessionId;
  await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });
  const ev = async (expression) => { const r = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  return {
    cmd, ev, errors, external,
    open: async (url) => { await cmd('Page.navigate', { url }); await until('page ready', () => ev(`document.readyState === 'complete' && document.querySelectorAll('.chip').length > 0`)); },
    screenshot: async () => Buffer.from((await cmd('Page.captureScreenshot')).data, 'base64'),
    close: async () => { const gone = new Promise((r) => proc.on('exit', r)); proc.kill(); await gone; rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); },
  };
}
