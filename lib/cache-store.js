// 서버용 캐시 저장소: 메모리에 두고 변경이 있으면 잠시 모았다가 JSON 파일 하나로 저장한다.
import { promises as fs } from 'node:fs';
import path from 'node:path';

export function fileStore(file, { delay = 2000 } = {}) {
  let map, timer = null, writing = Promise.resolve();
  const load = () => (map ??= fs.readFile(file, 'utf8')
    .then((s) => new Map(Object.entries(JSON.parse(s)).filter(([, e]) => e?.exp > Date.now())))
    .catch(() => new Map())); // 파일이 없거나 깨졌으면 빈 캐시로 시작
  const flush = () => {
    clearTimeout(timer); timer = null;
    writing = writing.then(async () => {
      const text = JSON.stringify(Object.fromEntries(await load()));
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(`${file}.tmp`, text); // 쓰다가 멈춰도 기존 파일이 깨지지 않게 임시 파일에 쓰고 바꾼다
      await fs.rename(`${file}.tmp`, file);
    }).catch((e) => console.error('cache write failed:', e.message));
    return writing;
  };
  const changed = () => { timer ??= setTimeout(flush, delay); };
  return {
    get: async (k) => (await load()).get(k),
    put: async (k, e) => { (await load()).set(k, e); changed(); },
    clear: async () => { (await load()).clear(); await flush(); },
    flush,
    /** 아직 저장하지 않은 변경이 있으면 저장하고 끝낸다 (서버 종료 시) */
    close: () => (timer ? flush() : writing),
  };
}
