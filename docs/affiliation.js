// arXiv 본문이 없는 논문의 소속을 DOI 로 확인한다. (브라우저·서버 공용, 둘 다 CORS 허용 GET)
//  1순위 OpenAlex 단건 조회: 목록 조회 한도가 소진돼도 동작하지만 초당 호출 제한이 있어 간격을 둔다.
//  2순위 Crossref: 출판사가 소속을 등록한 경우에만 값이 있다.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 같은 서버로 가는 호출의 시작 시각을 최소 gap(ms) 만큼 벌린다.
function pacer(gap) {
  let next = 0;
  return async () => { const now = Date.now(), at = Math.max(now, next); next = at + gap; if (at > now) await sleep(at - now); };
}

export const openAlexAffiliation = (w) => (w?.authorships || []).flatMap((a) => [...(a.raw_affiliation_strings || []), ...(a.institutions || []).map((i) => i.display_name)]).filter(Boolean).join(' ; ');
export const crossrefAffiliation = (m) => (m?.author || []).flatMap((a) => (a.affiliation || []).map((x) => x.name)).filter(Boolean).join(' ; ');

/** 본문 헤더와 DOI 조회 결과를 합친다. 둘 다 비었을 때 하나라도 일시적 실패(undefined)였으면 undefined, 확실히 없으면 '' */
export const pickAffiliation = (header, doi) => header || doi || (header === undefined || doi === undefined ? undefined : '');

/** doi → 소속 문자열. 등록된 소속이 없으면 '', 일시적 실패로 확인하지 못했으면 undefined */
export function createDoiLookup({ apiKey = '', gap = 250, backoff = 1500 } = {}) {
  const waitOa = pacer(gap), waitCr = pacer(gap);
  let oaFails = 0; // 연속 실패가 이어지면 OpenAlex 는 건너뛴다
  async function getJson(url, wait) {
    for (let i = 0; i < 3; i++) {
      await wait();
      let r;
      try { r = await fetch(url, { signal: AbortSignal.timeout(15000) }); if (r.ok) return { data: await r.json() }; } catch { return { failed: true }; }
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
    const c = await getJson(`https://api.crossref.org/works/${id}`, waitCr);
    return crossrefAffiliation(c.data?.message) || (failed || c.failed ? undefined : '');
  };
}
