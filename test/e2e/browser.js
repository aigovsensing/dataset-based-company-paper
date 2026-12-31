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

/** Chrome 을 띄운다. 시작에 실패하면 한 번 더 시도한다 */
export async function launch(opt) {
  try { return await launchOnce(opt); } catch (e) { console.error(`${e.message}\nretrying Chrome…`); return launchOnce(opt); }
}
async function launchOnce({ respond } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'e2e-chrome-'));
  // 데스크톱 서비스(D-Bus 세션)가 응답하지 않는 PC 에서는 첫 접속이 25초 걸리므로 연결하지 않게 한다
  // 샌드박스는 CI 의 일회용 가상머신에서만 끈다
  const proc = spawn(chromePath(), ['--headless=new', '--no-first-run', '--window-size=1400,1000', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--proxy-server=direct://', ...(process.env.CI ? ['--no-sandbox', '--disable-dev-shm-usage'] : []), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, DBUS_SESSION_BUS_ADDRESS: 'disabled:' } });
  let err = '', exited = false; proc.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
  const gone = new Promise((r) => { proc.on('exit', () => { exited = true; r(); }); proc.on('error', (e) => { exited = true; err += e.message; r(); }); });
  // 끝낼 때 Chrome 이 남으면 테스트 프로세스가 끝나지 않으므로 반드시 종료시킨다
  const close = async () => { proc.kill(); const force = setTimeout(() => proc.kill('SIGKILL'), 5000); await gone; clearTimeout(force); try { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* 임시 폴더는 남아도 된다 */ } };
  try { return await connect(); } catch (e) { const early = exited; await close(); throw new Error(`Chrome did not start (${early ? 'exited' : e.message}): ${err.trim() || 'no output'}`); }

  async function connect() {
    const wsUrl = await until('Chrome start', () => { if (exited) return 'exited'; const [port, p] = readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n'); return p && `ws://127.0.0.1:${port}${p}`; }, 30000);
    if (exited) throw new Error('exited');
    const ws = new WebSocket(wsUrl);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    let id = 0, session; const waiting = new Map(), errors = [], external = [];
    let dead = false; // Chrome 이 죽으면 응답을 영원히 기다리지 않고 바로 실패한다
    ws.onclose = () => { dead = true; for (const w of waiting.values()) w.no(new Error(`${w.method}: Chrome closed`)); waiting.clear(); };
    const cmd = (method, params = {}) => new Promise((ok, no) => { if (dead) return no(new Error(`${method}: Chrome closed`)); waiting.set(++id, { ok, no, method }); ws.send(JSON.stringify({ id, method, params, sessionId: session })); });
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
      close,
    };
  }
}
