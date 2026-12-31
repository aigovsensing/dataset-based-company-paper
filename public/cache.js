// 논문별 조회 결과(소속·활용 근거·인용 목록) 캐시와 검색 취소 도구. 브라우저·서버 공용이며 저장소(store)만 다르다.
//  store: { get(key), put(key, { v, exp }), clear() }  — 브라우저는 IndexedDB, 서버는 파일(lib/cache-store.js)
const DAY = 86400000;
const EMPTY_DAYS = 3; // "HTML 판 없음", "소속 미등록" 은 나중에 생길 수 있으므로 짧게 둔다

export function createCache(store, { now = Date.now } = {}) {
  const self = {
    hits: 0,
    /** 저장된 값. 없거나 만료됐으면 undefined (null·'' 은 "확인했지만 없음" 이라는 값이다) */
    async get(key) {
      const e = await Promise.resolve().then(() => store.get(key)).catch(() => null);
      if (!e || e.exp <= now()) return undefined;
      self.hits++;
      return e.v;
    },
    /** undefined 는 일시적 실패를 뜻하므로 저장하지 않는다. 저장소 오류는 검색을 막지 않는다. */
    async set(key, v, days = 30) {
      if (v === undefined) return;
      await Promise.resolve().then(() => store.put(key, { v, exp: now() + (v ? days : Math.min(days, EMPTY_DAYS)) * DAY })).catch(() => {});
    },
    async through(key, load, days) {
      const hit = await self.get(key);
      if (hit !== undefined) return hit;
      const v = await load();
      await self.set(key, v, days);
      return v;
    },
    clear: () => store.clear(),
  };
  return self;
}

export function memoryStore() {
  const m = new Map();
  return { get: (k) => m.get(k), put: (k, e) => { m.set(k, e); }, clear: () => m.clear() };
}

export function idbStore(name = 'paper-cache') {
  const wait = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  let db;
  const open = () => (db ??= (async () => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('papers').createIndex('exp', 'exp');
    const d = await wait(r);
    // 만료된 항목 정리
    const s = d.transaction('papers', 'readwrite').objectStore('papers');
    s.index('exp').openCursor(IDBKeyRange.upperBound(Date.now())).onsuccess = (e) => { const c = e.target.result; if (c) { c.delete(); c.continue(); } };
    return d;
  })());
  const tx = async (mode, f) => wait(f((await open()).transaction('papers', mode).objectStore('papers')));
  return { get: (k) => tx('readonly', (s) => s.get(k)), put: (k, e) => tx('readwrite', (s) => s.put(e, k)), clear: () => tx('readwrite', (s) => s.clear()) };
}

/** 취소되면 진행 중인 요청을 기다리지 않고 바로 AbortError 로 끝낸다 */
export function abortable(promise, signal) {
  if (!signal) return promise;
  return Promise.race([promise, new Promise((_, reject) => {
    const stop = () => reject(new DOMException('cancelled', 'AbortError'));
    if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
  })]);
}
