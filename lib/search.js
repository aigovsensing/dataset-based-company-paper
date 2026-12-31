import { buildMatchers, matchCompanies } from './companies.js';
import { classifyVenue } from './venue.js';
import { fetchArxivEvidence } from './evidence.js';
import { openAlexCandidates, semanticScholarCandidates } from './sources.js';
import { mapPool } from './http.js';
import { createDoiLookup } from '../docs/affiliation.js';
import { dedupe } from '../docs/lib.js';
import { resolveReference } from './reference.js';
import { L } from './i18n.js';

// 화면의 입력 예시(기본값)일 뿐, 기준 논문/키워드는 입력 내용으로부터 자동 결정된다.
export const DEFAULT_DATASET = {
  name: 'MTEB (Massive Text Embedding Benchmark)',
  url: 'https://github.com/embeddings-benchmark/mteb',
};

export { dedupe };

export async function runSearch({ fromYear, companies, dataset = DEFAULT_DATASET }, log = () => {}, progress = () => {}) {
  const ds = await resolveReference(dataset, log);
  const matchers = buildMatchers(companies);
  const keywords = ds.keywords;

  let cands, source;
  try {
    log(L('OpenAlex 에서 인용 논문 조회 중…', 'Querying citing papers from OpenAlex…'));
    cands = await openAlexCandidates({ refDoi: ds.refDoi, refOaId: ds.refOaId, refTitle: ds.refTitle, fromYear, log });
    source = L('OpenAlex', 'OpenAlex');
  } catch (e) {
    const why = e.message === 'rate-limit-budget' ? L('무료 한도 소진 — OPENALEX_API_KEY 설정 권장', 'free quota exhausted — set OPENALEX_API_KEY') : L(e.i18n?.ko ?? e.message, e.i18n?.en ?? e.message);
    log(L(`OpenAlex 사용 불가 (${why.ko}). Semantic Scholar 로 전환합니다.`, `OpenAlex unavailable (${why.en}). Switching to Semantic Scholar.`));
    cands = await semanticScholarCandidates({ refArxiv: ds.refArxiv, fromYear, log });
    source = L('Semantic Scholar + arXiv 본문·DOI 소속 조회', 'Semantic Scholar + arXiv papers / DOI affiliation lookup');
  }
  progress(0.3);

  // 1) 소속 정보가 있으면 즉시 회사 판별
  for (const c of cands) c.companies = matchCompanies(c.affiliationText, matchers);

  // 2) 소속 정보가 없는 후보(폴백)는 arXiv 본문 헤더에서, 본문이 없으면 DOI 로 소속을 확인. 매칭 후보는 근거 문장도 추출
  const pending = cands.filter((c) => c.source !== 'openalex');
  const withArxiv = pending.filter((c) => c.arxivId), noArxiv = pending.filter((c) => !c.arxivId);
  let skipped = 0;
  if (pending.length) {
    log(L(`소속 확인 중: arXiv 본문 ${withArxiv.length}건, DOI 조회 ${noArxiv.length}건`, `Checking affiliations: ${withArxiv.length} via arXiv papers, ${noArxiv.length} via DOI lookup`));
    const lookup = createDoiLookup({ apiKey: process.env.OPENALEX_API_KEY });
    let done = 0;
    const check = (c, text) => { if (!text) skipped++; c.companies = matchCompanies(text, matchers); progress(0.3 + 0.4 * (++done / pending.length)); };
    await Promise.all([
      mapPool(withArxiv, 8, async (c) => {
        const ev = await fetchArxivEvidence(c.arxivId, keywords);
        if (ev) c.evidence = ev;
        check(c, ev?.header || (await lookup(c.doi || `10.48550/arXiv.${c.arxivId}`)));
      }),
      mapPool(noArxiv, 4, async (c) => check(c, await lookup(c.doi))),
    ]);
  }

  let matched = cands.filter((c) => c.companies.length);
  log(L(`Major Company 소속 논문 ${matched.length}건 발견. 원문에서 데이터셋 활용 문구 확인 중…`, `Found ${matched.length} Major Company papers. Looking for dataset usage statements in the full text…`));
  await mapPool(matched.filter((c) => !c.evidence && c.arxivId), 6, async (c) => {
    c.evidence = await fetchArxivEvidence(c.arxivId, keywords);
  });
  progress(0.95);

  const items = matched.map((c) => ({
    title: c.title, year: c.year, date: c.date, companies: c.companies,
    url: c.arxivId ? `https://arxiv.org/abs/${c.arxivId}` : c.landing,
    publishedUrl: c.landing, publishedPdf: c.publishedPdf || null, doi: c.doi, arxivId: c.arxivId,
    venueInfo: classifyVenue(c.venue),
    dataset: ds.name,
    evidence: c.evidence ? { level: c.evidence.level, mentions: c.evidence.mentions, snippets: c.evidence.snippets } : null,
  }));
  const results = dedupe(items).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  progress(1);
  return { source, fromYear, total: results.length, scanned: cands.length, skipped, reference: { title: ds.refTitle, arxiv: ds.refArxiv }, keywords, results };
}
