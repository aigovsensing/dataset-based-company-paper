// arXiv 본문이 없는 논문의 소속을 DOI 로 확인한다. (브라우저·서버 공용, 둘 다 CORS 허용 GET)
//  1순위 OpenAlex 단건 조회: 목록 조회 한도가 소진돼도 동작하지만 초당 호출 제한이 있어 간격을 둔다.
//  2순위 Crossref: 출판사가 소속을 등록한 경우에만 값이 있다.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 같은 서버로 가는 호출의 시작 시각을 최소 gap(ms) 만큼 벌린다.
function pacer(gap) {
  let next = 0;
  return async () => { const now = Date.now(), at = Math.max(now, next); next = at + gap; if (at > now) await sleep(at - now); };
}
// 한 번에 하나씩 실행한다
function oneByOne() {
  let last = Promise.resolve();
  return (f) => { const run = last.then(f); last = run.catch(() => {}); return run; };
}

export const openAlexAffiliation = (w) => (w?.authorships || []).flatMap((a) => [...(a.raw_affiliation_strings || []), ...(a.institutions || []).map((i) => i.display_name)]).filter(Boolean).join(' ; ');
export const crossrefAffiliation = (m) => (m?.author || []).flatMap((a) => (a.affiliation || []).map((x) => x.name)).filter(Boolean).join(' ; ');

/** 본문 헤더와 DOI 조회 결과를 합친다. 둘 다 비었을 때 하나라도 일시적 실패(undefined)였으면 undefined, 확실히 없으면 '' */
export const pickAffiliation = (header, doi) => header || doi || (header === undefined || doi === undefined ? undefined : '');

/** doi → 소속 문자열. 등록된 소속이 없으면 '', 일시적 실패로 확인하지 못했으면 undefined */
export function createDoiLookup({ apiKey = '', gap = 250, backoff = 1500, slow = 5000 } = {}) {
  const waitOa = pacer(gap), waitCr = pacer(gap), single = oneByOne(); // Crossref 는 동시 접속을 1개만 허용한다
  let oaFails = 0; // 연속 실패가 이어지면 OpenAlex 는 건너뛴다
  let crDown = 0; // 2 이상이면 Crossref 에 연결할 수 없는 환경으로 보고 건너뛴다 (한 건씩 부르므로 매번 기다리면 검색이 끝나지 않는다)
  async function getJson(url, wait) {
    for (let i = 0; i < 3; i++) {
      await wait();
      const at = Date.now();
      let r;
      try { r = await fetch(url, { signal: AbortSignal.timeout(15000) }); if (r.ok) return { data: await r.json() }; } catch { // 연결 실패: 바로 끊긴 경우만 한 번 더 시도하고, 오래 기다리다 실패했으면 다시 기다리지 않는다
        const late = Date.now() - at >= slow;
        if (i || late) return { failed: true, down: late ? 2 : 1 };
        await sleep(backoff); continue;
      }
      if (r.status !== 429 && r.status < 500) return { data: null }; // 등록되지 않은 DOI
      if (i < 2) await sleep(backoff * (i + 1));
    }
    return { failed: true };
  }
  return async (doi) => {
    if (!doi) return '';
    const id = encodeURIComponent(doi);
    let failed = oaFails >= 5;
    if (oaFails < 5) {
      const r = await getJson(`https://api.openalex.org/works/doi:${id}?select=id,authorships${apiKey ? `&api_key=${encodeURIComponent(apiKey)}` : ''}`, waitOa);
      failed = !!r.failed;
      oaFails = r.failed ? oaFails + 1 : 0;
      const text = openAlexAffiliation(r.data);
      if (text) return text;
    }
    const c = await single(async () => {
      if (crDown >= 2) return { failed: true };
      const r = await getJson(`https://api.crossref.org/works/${id}`, waitCr);
      crDown = r.down ? crDown + r.down : 0;
      return r;
    });
    return crossrefAffiliation(c.data?.message) || (failed || c.failed ? undefined : '');
  };
}
