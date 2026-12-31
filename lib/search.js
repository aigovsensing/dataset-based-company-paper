import { buildMatchers, matchCompanies } from './companies.js';
import { classifyVenue } from './venue.js';
import { fetchArxivEvidence, headerKey, EVIDENCE_VERSION } from './evidence.js';
import { openAlexCandidates, semanticScholarCandidates } from './sources.js';
import { mapPool } from './http.js';
import { createDoiLookup, pickAffiliation } from '../docs/affiliation.js';
import { createCache, memoryStore, abortable } from '../docs/cache.js';
import { dedupe } from '../docs/lib.js';
import { resolveReference } from './reference.js';
import { L } from './i18n.js';

// 화면의 입력 예시(기본값)일 뿐, 기준 논문/키워드는 입력 내용으로부터 자동 결정된다.
export const DEFAULT_DATASET = {
  name: 'MTEB (Massive Text Embedding Benchmark)',
  url: 'https://github.com/embeddings-benchmark/mteb',
};

export { dedupe };

/**
 * partial(결과): 새 논문을 찾거나 활용 문구를 확인할 때마다 지금까지의 결과로 호출된다.
 * signal 로 취소하면 그때까지의 결과를 { cancelled: true } 와 함께 돌려준다 (기준 논문을 찾기 전이면 AbortError).
 */
export async function runSearch({ fromYear, companies, dataset = DEFAULT_DATASET }, onLog = () => {}, onProgress = () => {}, { signal, partial, cache = createCache(memoryStore()) } = {}) {
  // 취소 뒤에 끝난 요청이 결과를 바꾸지 않게 한다
  const live = (f) => (...a) => { if (!signal?.aborted) f?.(...a); };
  const log = live(onLog), progress = live(onProgress);
  const matchers = buildMatchers(companies);
  const state = { source: L('OpenAlex', 'OpenAlex'), scanned: 0, skipped: 0, failed: 0, matched: [] };
  let ds = null;
  const snapshot = (extra) => {
    const results = dedupe(state.matched.map((c) => ({
      title: c.title, year: c.year, date: c.date, companies: c.companies,
      url: c.arxivId ? `https://arxiv.org/abs/${c.arxivId}` : c.landing,
      publishedUrl: c.landing, publishedPdf: c.publishedPdf || null, doi: c.doi, arxivId: c.arxivId,
      venueInfo: classifyVenue(c.venue, c),
      dataset: ds.name, evidence: c.evidence || null, pending: !!c.arxivId && c.evidence === undefined,
    })));
    return { source: state.source, fromYear, total: results.length, scanned: state.scanned, skipped: state.skipped, failed: state.failed + state.matched.filter((c) => c.unchecked).length, reference: { title: ds.refTitle, arxiv: ds.refArxiv }, keywords: ds.keywords, results, ...extra };
  };
  const changed = live(() => partial?.(snapshot()));
  const hits0 = cache.hits;

  const run = async () => {
    ds = await resolveReference(dataset, log);
    const { keywords } = ds;
    const evidenceKey = (id) => `e${EVIDENCE_VERSION}:${id}:${keywords.join('|')}`;
    // 전문 하나로 소속(header)과 활용 근거를 함께 얻으므로 둘 다 저장해 둔다
    const loadPaper = async (id) => {
      const r = await fetchArxivEvidence(id, keywords);
      if (!r) { await cache.set(headerKey(id), r); await cache.set(evidenceKey(id), r); return { header: r, evidence: r }; }
      const { header, ...evidence } = r;
      await cache.set(headerKey(id), header); await cache.set(evidenceKey(id), evidence);
      return { header, evidence };
    };
    const addEvidence = async (c) => {
      let e = await cache.get(evidenceKey(c.arxivId));
      if (e === undefined) e = (await loadPaper(c.arxivId)).evidence;
      c.evidence = e ?? null; c.unchecked = e === undefined;
      changed();
    };

    let cands;
    try {
      log(L('OpenAlex 에서 인용 논문 조회 중…', 'Querying citing papers from OpenAlex…'));
      cands = await openAlexCandidates({ refDoi: ds.refDoi, refOaId: ds.refOaId, refTitle: ds.refTitle, fromYear, log, signal });
    } catch (e) {
      const why = e.message === 'rate-limit-budget' ? L('무료 한도 소진 — OPENALEX_API_KEY 설정 권장', 'free quota exhausted — set OPENALEX_API_KEY') : L(e.i18n?.ko ?? e.message, e.i18n?.en ?? e.message);
      log(L(`OpenAlex 사용 불가 (${why.ko}). Semantic Scholar 로 전환합니다.`, `OpenAlex unavailable (${why.en}). Switching to Semantic Scholar.`));
      state.source = L('Semantic Scholar + arXiv 본문·DOI 소속 조회', 'Semantic Scholar + arXiv papers / DOI affiliation lookup');
      cands = await semanticScholarCandidates({ refArxiv: ds.refArxiv, fromYear, log, cache, signal });
    }
    progress(0.3);

    // 1) 소속 정보가 있으면 즉시 회사 판별
    const check = (c, text) => { state.scanned++; c.companies = matchCompanies(text, matchers); if (c.companies.length) state.matched.push(c); };
    for (const c of cands) if (c.source === 'openalex') check(c, c.affiliationText);
    if (state.matched.length) changed();

    // 2) 소속 정보가 없는 후보(폴백)는 arXiv 본문 헤더에서, 본문이 없으면 DOI 로 소속을 확인. 매칭되면 근거 문장도 바로 추출
    const pending = cands.filter((c) => c.source !== 'openalex');
    const withArxiv = pending.filter((c) => c.arxivId), noArxiv = pending.filter((c) => !c.arxivId);
    if (pending.length) {
      log(L(`소속 확인 중: arXiv 본문 ${withArxiv.length}건, DOI 조회 ${noArxiv.length}건`, `Checking affiliations: ${withArxiv.length} via arXiv papers, ${noArxiv.length} via DOI lookup`));
      const find = createDoiLookup({ apiKey: process.env.OPENALEX_API_KEY });
      const lookup = (doi) => (doi ? cache.through(`d:${doi.toLowerCase()}`, () => find(doi)) : '');
      let done = 0;
      const checkLate = async (c, text) => {
        if (!text) state[text === undefined ? 'failed' : 'skipped']++; // undefined 는 일시적 실패(다시 검색하면 확인)
        check(c, text);
        progress(0.3 + 0.6 * (++done / pending.length));
        if (!c.companies.length) return;
        changed();
        if (c.arxivId && c.evidence === undefined) await addEvidence(c);
      };
      await Promise.all([
        mapPool(withArxiv, 8, async (c) => {
          let header = await cache.get(headerKey(c.arxivId));
          if (header === undefined) ({ header, evidence: c.evidence } = await loadPaper(c.arxivId));
          await checkLate(c, header || pickAffiliation(header, await lookup(c.doi || `10.48550/arXiv.${c.arxivId}`)));
        }, signal),
        mapPool(noArxiv, 4, async (c) => checkLate(c, await lookup(c.doi)), signal),
      ]);
    }

    const rest = state.matched.filter((c) => c.arxivId && c.evidence === undefined);
    log(L(`Major Company 소속 논문 ${state.matched.length}건 발견.`, `Found ${state.matched.length} Major Company papers.`));
    if (rest.length) log(L(`원문에서 데이터셋 활용 문구 확인 중: ${rest.length}건`, `Looking for dataset usage statements in the full text: ${rest.length}`));
    let n = 0;
    await mapPool(rest, 6, async (c) => { await addEvidence(c); progress(0.3 + 0.7 * (++n / rest.length)); }, signal);
    const reused = cache.hits - hits0;
    if (reused) log(L(`이전에 조회해 저장해 둔 정보 ${reused}건을 재사용했습니다.`, `Reused ${reused} lookups saved from earlier searches.`));
  };
  try { await abortable(run(), signal); }
  catch (e) { if (signal?.aborted && ds) return snapshot({ cancelled: true }); throw e; }
  progress(1);
  return snapshot();
}
