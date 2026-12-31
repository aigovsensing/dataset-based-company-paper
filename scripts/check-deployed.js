// 배포된 사이트의 파일이 저장소의 docs/ 와 같아질 때까지 기다린다.  node scripts/check-deployed.js <사이트 URL> [최대 분]
import { readFileSync, readdirSync } from 'node:fs';
import { rootPath } from './sync-shared.js';

const [, , site, minutes = '10'] = process.argv;
if (!site) { console.error('usage: node scripts/check-deployed.js <site url> [minutes]'); process.exit(2); }
const walk = (d) => readdirSync(rootPath(d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : `${d}/${e.name}`));
const files = walk('docs').map((f) => f.slice(5)).filter((f) => !f.startsWith('.'));
const end = Date.now() + Number(minutes) * 60000;
let left = files;
for (;;) {
  const differs = await Promise.all(left.map(async (f) => {
    try { const r = await fetch(`${new URL(f, site)}?check=${Date.now()}`, { signal: AbortSignal.timeout(20000) }); return !r.ok || !Buffer.from(await r.arrayBuffer()).equals(readFileSync(rootPath(`docs/${f}`))); }
    catch { return true; }
  }));
  left = left.filter((_, i) => differs[i]);
  if (!left.length) { console.log(`${files.length} files match ${site}`); break; }
  if (Date.now() > end) { console.error('not deployed:', left.join(', ')); process.exit(1); }
  console.log(`waiting for ${left.length} file(s): ${left.slice(0, 5).join(', ')}`);
  await new Promise((r) => setTimeout(r, 15000));
}
