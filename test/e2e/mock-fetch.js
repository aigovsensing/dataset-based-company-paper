// server.js 를 `node --import ./test/e2e/mock-fetch.js server.js` 로 띄우면 외부 요청이 모두 고정 응답을 받는다.
import { respond } from './fixtures.js';
globalThis.fetch = async (url) => {
  const r = respond(String(url));
  await new Promise((s) => setTimeout(s, r === 'hang' ? 1e9 : 20));
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.type } });
};
