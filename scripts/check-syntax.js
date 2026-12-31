// 모든 .js 의 문법과, 공용 파일이 docs/ 와 같은지 확인한다.  npm run check
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { SHARED, rootPath } from './sync-shared.js';

const walk = (d) => readdirSync(rootPath(d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : `${d}/${e.name}`));
const files = ['server.js', ...['docs', 'lib', 'public', 'scripts', 'test'].flatMap(walk)].filter((f) => path.extname(f) === '.js');
let bad = 0;
for (const f of files) { const r = spawnSync(process.execPath, ['--check', rootPath(f)], { encoding: 'utf8' }); if (r.status) { bad++; console.error(r.stderr); } }
for (const [a, b] of SHARED) if (readFileSync(rootPath(a), 'utf8') !== readFileSync(rootPath(b), 'utf8')) { bad++; console.error(`${b} differs from ${a} (npm run sync)`); }
console.log(`${files.length} files checked, ${bad} problem(s)`);
process.exit(bad ? 1 : 0);
