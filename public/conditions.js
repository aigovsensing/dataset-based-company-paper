// 검색 조건(데이터셋·연도·회사 선택)의 기억과 공유 링크. public/ 과 docs/ 가 같은 파일을 쓴다 (npm run sync).
// 링크로 받은 조건은 입력란에 채우기만 하고 검색을 자동으로 시작하지 않는다. API 키는 링크에 넣지 않는다.
const PARAMS = { ds: 'dsName', url: 'dsUrl', ref: 'dsRef', kw: 'dsKeywords', from: 'fromYear' };

/** 조건 → 'ds=…&url=…'. 회사는 전체 선택이 아닐 때만 co 를 이름마다 하나씩 넣는다 */
export function toQuery(values, selected, all) {
  const q = new URLSearchParams();
  for (const [p, id] of Object.entries(PARAMS)) if (values[id]) q.set(p, values[id]);
  if (selected.length !== all.length) for (const n of selected.length ? selected : ['']) q.append('co', n);
  return q.toString();
}
/** 링크의 조건. 데이터셋 정보가 없으면 null. companies: null 이면 전체 선택 */
export function fromQuery(search) {
  const q = new URLSearchParams(search);
  if (!q.get('ds') && !q.get('url')) return null;
  const values = {};
  for (const [p, id] of Object.entries(PARAMS)) values[id] = (q.get(p) || '').trim().slice(0, 500);
  if (!/^20\d\d$/.test(values.fromYear)) delete values.fromYear; // 잘못된 연도는 기본값을 쓴다
  return { values, companies: q.has('co') ? q.getAll('co').filter(Boolean) : null };
}

/** all(): 회사 이름 전체, selected(): 선택된 이름, select(이름들): 선택 바꾸기 */
export function createConditions({ all, selected, select, storage = window.localStorage, key = 'conditions' }) {
  const ids = Object.values(PARAMS).filter((id) => document.getElementById(id)); // 키워드 칸은 서버 버전에만 있다
  const el = (id) => document.getElementById(id);
  const read = () => Object.fromEntries(ids.map((id) => [id, el(id).value.trim()]));
  const fill = (values) => { for (const id of ids) if (values[id] != null) el(id).value = values[id]; };
  const defaults = read();
  return {
    /** 처음 열 때: 링크 > 지난번 조건 > 기본값. 반환: { from: 'link'|'saved'|'', missing: 이 목록에 없는 회사 } */
    restore(search = window.location.search) {
      const link = fromQuery(search);
      if (link) {
        fill({ ...defaults, ...link.values });
        if (link.companies) select(all().filter((n) => link.companies.includes(n)));
        return { from: 'link', missing: (link.companies || []).filter((n) => !all().includes(n)) };
      }
      let s = null;
      try { s = JSON.parse(storage.getItem(key)); } catch { /* 저장소 사용 불가 */ }
      if (!s?.values?.dsName) return { from: '', missing: [] };
      fill(s.values);
      const off = Array.isArray(s.off) ? s.off : []; // 해제한 회사를 기억하므로 새로 추가된 회사는 선택된 상태다
      select(all().filter((n) => !off.includes(n)));
      return { from: 'saved', missing: [] };
    },
    save() {
      const values = read(), on = new Set(selected());
      if (values.fromYear === defaults.fromYear) delete values.fromYear; // 기본값(올해-3)은 해가 바뀌면 따라가야 하므로 저장하지 않는다
      try { storage.setItem(key, JSON.stringify({ values, off: all().filter((n) => !on.has(n)) })); } catch { /* 무시 */ }
    },
    reset() { try { storage.removeItem(key); } catch { /* 무시 */ } fill(defaults); select(all()); },
    link: () => `${window.location.origin}${window.location.pathname}?${toQuery(read(), [...selected()], all())}`,
    /** 같은 조건인지 비교하는 열쇠 (저장된 마지막 결과를 찾을 때 사용) */
    id: () => JSON.stringify([read(), [...selected()].sort()]),
  };
}
