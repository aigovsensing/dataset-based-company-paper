// 정적 웹앱(docs/)과 서버 버전이 같이 쓰는 파일을 docs/ 기준으로 복사한다. 어긋나면 test/shared.test.js 가 실패한다.
import { copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SHARED = [
  ['docs/i18n.js', 'public/i18n.js'], ['docs/style.css', 'public/style.css'], ['docs/results-ui.js', 'public/results-ui.js'],
  ['docs/results-view.js', 'public/results-view.js'], ['docs/conditions.js', 'public/conditions.js'], ['docs/cache.js', 'public/cache.js'],
  ['docs/venue.js', 'lib/venue.js'],
];
export const rootPath = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
if (process.argv[1] === fileURLToPath(import.meta.url)) for (const [from, to] of SHARED) { copyFileSync(rootPath(from), rootPath(to)); console.log(`${from} -> ${to}`); }
