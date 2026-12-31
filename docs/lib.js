// 브라우저 전용 로직 (서버 없이 OpenAlex 를 직접 호출). GitHub Pages(docs/) 용.
export { classifyVenue } from './venue.js';
import { createCache, memoryStore, abortable } from './cache.js';
import { EVIDENCE_VERSION, fetchArxivHeader, fetchArxivEvidence, parseArxivId, arxivFromUrl, readmeUrls, mostMentionedArxiv, arxivIdFrom } from './evidence.js';
import { createDoiLookup, openAlexAffiliation, pickAffiliation } from './affiliation.js';

// 화면에 보이는 메시지는 {ko, en} 쌍으로 만들어 브라우저가 현재 언어로 고른다.
export const L = (ko, en) => ({ ko, en });
export class I18nError extends Error {
  constructor(ko, en, extra = {}) { super(en ?? ko); this.i18n = { ko, en: en ?? ko }; Object.assign(this, extra); }
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function normalize(list) {
  const seen = new Set();
  return list.map((c) => {
    const name = String(c?.name ?? '').trim();
    if (!name) throw new I18nError('회사 이름이 비어 있습니다.', 'Company name is empty.');
    if (seen.has(name.toLowerCase())) throw new I18nError(`중복된 회사: ${name}`, `Duplicate company: ${name}`);
    seen.add(name.toLowerCase());
    return { name, aliases: [...new Set([name, ...(c.aliases || [])].map((a) => String(a).trim()).filter(Boolean))] };
  });
}
export const buildMatchers = (companies) => companies.map((c) => ({
  name: c.name,
  re: new RegExp(`(^|[^\\p{L}\\p{N}])(${c.aliases.map(escapeRe).join('|')})(?![\\p{L}\\p{N}])`, 'iu'),
}));
export const matchCompanies = (text, ms) => (text ? ms.filter((m) => m.re.test(text)).map((m) => m.name) : []);

const norm = (t = '') => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

async function getJson(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    let r, body;
    try { r = await fetch(url, { signal: AbortSignal.timeout(30000) }); if (r.ok) return await r.json(); body = await r.text(); }
    catch { if (i < tries - 1) await sleep(1000 * 2 ** i); continue; } // 연결 실패·응답 없음
    if (r.status === 429 && /budget/i.test(body)) throw new I18nError('OpenAlex 무료 한도가 소진되었습니다. 무료 API 키(https://openalex.org)를 "OpenAlex API 키" 칸에 입력하거나, 서버 버전(npm start)을 사용하세요 (자동으로 Semantic Scholar 로 전환).', 'The free OpenAlex quota is exhausted. Enter a free API key (https://openalex.org) in the "OpenAlex API key" field, or use the server version (npm start), which switches to Semantic Scholar automatically.', { budget: true });
    if (r.status < 500 && r.status !== 429) throw new Error(`OpenAlex HTTP ${r.status}`);
    await new Promise((s) => setTimeout(s, 1500 * 2 ** i));
  }
  throw new I18nError('OpenAlex 요청 실패', 'OpenAlex request failed');
}


// ---- 기준 논문 / 키워드 자동 결정 (필수 입력: 데이터셋 명칭, URL 만으로 동작) ----
const KNOWN = [{ match: /embeddings-benchmark\/mteb/i, refArxiv: '2210.07316' }];
export function deriveKeywords(name = '') {
  const parts = name.split(/[()]/).map((x) => x.trim()).filter((x) => x.length >= 3);
  const acr = (name.match(/\b[A-Z][A-Za-z0-9-]*[A-Z0-9][A-Za-z0-9-]*\b/g) || []).filter((w) => w.length >= 3 && /[A-Z].*[A-Z]|\d/.test(w));
  return [...new Set([...parts, ...acr, name.trim()].filter(Boolean))];
}
async function readmeArxiv(url) {
  for (const raw of readmeUrls(url)) {
    try {
      const r = await fetch(raw, { signal: AbortSignal.timeout(20000) });
      if (!r.ok) continue;
      const best = mostMentionedArxiv(await r.text());
      if (best) return best;
    } catch { /* 다음 후보 */ }
  }
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function mapPool(items, limit, fn, signal) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (i < items.length && !signal?.aborted) { const idx = i++; await fn(items[idx], idx); } }));
}

// ---- Semantic Scholar (GET 만 CORS 허용, 키 없이 사용 가능). OpenAlex 한도 소진 시 대체 경로 ----
const S2 = 'https://api.semanticscholar.org/graph/v1';
async function s2Json(url, signal) {
  const tries = 8; // 키 없이 쓰면 429 가 잦지만 금방 풀리므로 짧은 간격으로 여러 번 시도한다
  let limited = false;
  for (let i = 0; i < tries; i++) {
    if (signal?.aborted) throw signal.reason; // 취소 뒤에는 재시도하지 않는다
    let r = null;
    try { r = await fetch(url, { signal: AbortSignal.timeout(60000) }); if (r.ok) return await r.json(); } catch { r = null; /* 연결 실패·응답 없음·중간에 끊김 → 재시도 */ }
    if (r && r.status < 500 && r.status !== 429) throw new Error(`Semantic Scholar HTTP ${r.status}`);
    if (r) limited = true;
    if (i < tries - 1) await sleep(Math.min(1500 * 1.5 ** i, 8000));
  }
  // 429 응답에는 CORS 헤더가 없어 브라우저에서는 연결 실패와 똑같이 보인다. no-cors 요청은 서버에 닿기만 하면 성공하므로 이것으로 구분한다.
  if (!limited) limited = await fetch(url, { mode: 'no-cors', signal: AbortSignal.timeout(15000) }).then(() => true, () => false);
  if (limited) throw new I18nError('Semantic Scholar 요청이 제한되었습니다. 잠시 후 다시 시도하세요.', 'Semantic Scholar is rate-limiting requests. Please try again shortly.');
  throw new I18nError('Semantic Scholar 에 연결할 수 없습니다. 네트워크·프록시·방화벽 설정을 확인하세요.', 'Cannot reach Semantic Scholar. Check your network, proxy or firewall settings.');
}
async function s2Match(name, keywords) {
  for (const query of new Set([name, ...name.split(/[()]/).map((x) => x.trim()).filter((x) => x.length >= 4)])) {
    try {
      const r = await s2Json(`${S2}/paper/search/match?query=${encodeURIComponent(query)}&fields=title,externalIds`);
      const hit = (r.data || []).find((w) => w.title && keywords.some((k) => w.title.toLowerCase().includes(k.toLowerCase())) && w.externalIds?.ArXiv);
      if (hit) return { refArxiv: hit.externalIds.ArXiv, refDoi: `10.48550/arXiv.${hit.externalIds.ArXiv}`, refTitle: hit.title };
    } catch { /* 다음 후보 */ }
  }
  return null;
}

export async function resolveReference(input, q, log) {
  const name = input.name.trim();
  const keywords = deriveKeywords(name);
  const given = (input.refArxiv || '').trim(), givenId = parseArxivId(given);
  if (given && !givenId) throw new I18nError(`기준 논문 arXiv ID 형식이 올바르지 않습니다: ${given} (예: 2210.07316 또는 https://arxiv.org/abs/2210.07316)`, `Invalid reference paper arXiv ID: ${given} (e.g. 2210.07316 or https://arxiv.org/abs/2210.07316)`);
  let refArxiv = givenId || arxivFromUrl(input.url) || KNOWN.find((k) => k.match.test(input.url))?.refArxiv || (await readmeArxiv(input.url));
  if (refArxiv) { log(L(`기준 논문 arXiv:${refArxiv}`, `Reference paper arXiv:${refArxiv}`)); return { name, keywords, refDoi: `10.48550/arXiv.${refArxiv}`, refArxiv, refTitle: name }; }
  for (const query of new Set([name, ...name.split(/[()]/).map((x) => x.trim()).filter((x) => x.length >= 4)])) {
    let hit;
    try {
      const r = await getJson(q('/works', { search: query, 'per-page': 5, select: 'id,title,doi,cited_by_count' }));
      hit = (r.results || []).filter((w) => w.title && keywords.some((k) => w.title.toLowerCase().includes(k.toLowerCase()))).sort((a, b) => b.cited_by_count - a.cited_by_count)[0];
    } catch (e) { if (!e.budget) throw e; break; /* OpenAlex 한도 소진 → Semantic Scholar 제목 검색으로 대체 */ }
    if (hit) { log(L(`기준 논문 자동 탐색(제목 검색): ${hit.title}`, `Reference paper auto-detected (title search): ${hit.title}`)); return { name, keywords, refOaId: hit.id.split('/').pop(), refTitle: hit.title, refArxiv: arxivIdFrom(hit.doi || '') }; }
  }
  const s2 = await s2Match(name, keywords);
  if (s2) { log(L(`기준 논문 자동 탐색(Semantic Scholar 제목 검색): ${s2.refTitle}`, `Reference paper auto-detected (Semantic Scholar title search): ${s2.refTitle}`)); return { name, keywords, ...s2 }; }
  throw new I18nError('기준 논문을 자동으로 찾지 못했습니다. 고급 옵션의 "기준 논문 arXiv ID"를 입력해 주세요.', 'Could not find the reference paper automatically. Please enter the "Reference paper arXiv ID" in Advanced options.');
}

const nonArxiv = (u) => u && !/arxiv\.org/i.test(u);
const toItem = (c, companies, ds) => ({
  title: c.title, year: c.year, date: c.date, companies, doi: c.doi, arxivId: c.arxivId,
  url: c.arxivId ? `https://arxiv.org/abs/${c.arxivId}` : c.landing, publishedUrl: c.landing, publishedPdf: c.publishedPdf || null,
  venue: c.venue, dataset: ds.name, evidence: null, pending: !!c.arxivId, // pending: 원문의 활용 문구를 아직 확인하지 않음
});

// 경로 1: OpenAlex (소속 문자열을 그대로 받으므로 가장 정확/빠름)
async function searchOpenAlex({ fromYear, ds, matchers, q, log, progress, state, changed, signal }) {
  let ref;
  if (ds.refOaId) ref = { id: ds.refOaId, title: ds.refTitle };
  else {
    try { ref = await getJson(q(`/works/doi:${ds.refDoi}`, { select: 'id,title' })); }
    catch (e) { if (e.budget) throw e; ref = (await getJson(q('/works', { search: ds.refTitle, 'per-page': 1, select: 'id,title' }))).results?.[0]; }
  }
  if (!ref?.id) throw new I18nError('OpenAlex 에서 기준 논문을 찾지 못했습니다.', 'Reference paper not found in OpenAlex.');
  const refId = ref.id.split('/').pop();
  log(L(`기준 논문: ${ref.title}`, `Reference paper: ${ref.title}`));

  const { found } = state;
  let scanned = 0;
  for (let page = 1; page <= 50 && !signal?.aborted; page++) {
    const r = await getJson(q('/works', {
      filter: `cites:${refId},from_publication_date:${fromYear}-01-01`, sort: 'publication_date:desc', 'per-page': 200, page,
      select: 'id,doi,title,publication_date,publication_year,primary_location,locations,authorships',
    }));
    const total = r.meta?.count ?? 0;
    for (const w of r.results || []) {
      scanned++;
      const cs = matchCompanies(openAlexAffiliation(w), matchers);
      if (!cs.length) continue;
      const locs = [w.primary_location, ...(w.locations || [])].filter(Boolean);
      const axLoc = locs.find((l) => /arxiv\.org/i.test(l.landing_page_url || ''));
      const pub = locs.find((l) => l.source && l.source.type !== 'repository');
      const doi = (w.doi || '').replace(/^https?:\/\/doi\.org\//, '');
      found.push(toItem({
        title: w.title, year: w.publication_year, date: w.publication_date, doi,
        arxivId: arxivIdFrom(axLoc?.landing_page_url) || arxivIdFrom(doi),
        publishedPdf: (nonArxiv(pub?.pdf_url) ? pub.pdf_url : null) || locs.map((l) => l.pdf_url).find(nonArxiv) || null,
        landing: pub?.landing_page_url || axLoc?.landing_page_url || (doi ? `https://doi.org/${doi}` : w.id),
        venue: pub ? { name: pub.source.display_name, type: pub.source.type } : { name: 'arXiv', type: 'repository' },
      }, cs, ds));
    }
    log(L(`인용 논문 ${scanned} / ${total} 확인, Major Company ${found.length}건`, `Checked ${scanned} / ${total} citing papers, ${found.length} from Major Companies`));
    state.scanned = scanned; changed();
    progress((total ? scanned / total : 1) * 0.6);
    if (!r.results?.length || scanned >= total) break;
  }
}

// 경로 2: Semantic Scholar 인용 목록 + arXiv HTML 본문 헤더(저자·소속). 모두 브라우저에서 직접 호출 가능한 GET.
async function searchFallback({ fromYear, ds, matchers, apiKey, log, progress, state, changed, cache, evidenceOf, signal }) {
  const fields = 'title,year,venue,publicationVenue,publicationDate,externalIds,journal,openAccessPdf';
  const cands = [];
  for (let offset = 0; offset < 9500; offset += 500) {
    // 인용 목록은 하루 동안 재사용한다. 호출 제한으로 중간에 실패해도 다음 검색은 받은 데서 이어진다.
    const url = `${S2}/paper/arXiv:${ds.refArxiv}/citations?fields=${fields}&limit=500&offset=${offset}`;
    const r = await cache.through(`s2:${url}`, () => s2Json(url, signal), 1).catch((e) => {
      if (/HTTP 404/.test(e.message)) throw new I18nError(`Semantic Scholar 에서 arXiv:${ds.refArxiv} 논문을 찾지 못했습니다. 기준 논문 arXiv ID 를 확인해 주세요.`, `Semantic Scholar could not find arXiv:${ds.refArxiv}. Please check the reference paper arXiv ID.`);
      throw e;
    });
    for (const { citingPaper: p } of r.data || []) {
      if (!p?.title || (p.year && p.year < fromYear)) continue;
      const ax = p.externalIds?.ArXiv || null, doi = p.externalIds?.DOI || '', pv = p.publicationVenue;
      cands.push({
        title: p.title, date: p.publicationDate || (p.year ? `${p.year}-01-01` : ''), year: p.year, doi,
        arxivId: ax || arxivIdFrom(doi),
        publishedPdf: nonArxiv(p.openAccessPdf?.url) ? p.openAccessPdf.url : null,
        landing: ax ? `https://arxiv.org/abs/${ax}` : doi ? `https://doi.org/${doi}` : `https://www.semanticscholar.org/paper/${p.paperId}`,
        venue: { name: pv?.name || p.venue || p.journal?.name || '', type: pv?.type || '' },
      });
    }
    log(L(`Semantic Scholar 인용 논문 수집: ${cands.length}건`, `Semantic Scholar citing papers collected: ${cands.length}`));
    progress(0.2 * Math.min(1, (offset + 500) / 5000));
    if (!r.next) break;
  }
  const withArxiv = cands.filter((c) => c.arxivId), noArxiv = cands.filter((c) => !c.arxivId);
  log(L(`소속 확인 중: arXiv 본문 ${withArxiv.length}건, DOI 조회 ${noArxiv.length}건`, `Checking affiliations: ${withArxiv.length} via arXiv papers, ${noArxiv.length} via DOI lookup`));
  const { found } = state, find = createDoiLookup({ apiKey });
  const lookup = (doi) => (doi ? cache.through(`d:${doi.toLowerCase()}`, () => find(doi)) : '');
  let done = 0;
  const check = async (c, text) => { // text: undefined 는 일시적 실패(다시 검색하면 확인), '' 는 등록된 소속 없음
    if (!text) state[text === undefined ? 'failed' : 'skipped']++;
    const cs = matchCompanies(text, matchers);
    const item = cs.length ? toItem(c, cs, ds) : null;
    if (item) found.push(item);
    state.scanned = ++done;
    if (item) changed();
    progress(0.2 + 0.75 * (done / cands.length));
    if (done % 50 === 0 || done === cands.length) log(L(`소속 확인 ${done} / ${cands.length}, Major Company ${found.length}건`, `Affiliations checked ${done} / ${cands.length}, ${found.length} from Major Companies`));
    if (item?.arxivId) await evidenceOf(item); // 찾는 즉시 활용 문구까지 확인해 중간 결과에 보여 준다
  };
  await Promise.all([
    // HTML 판이 없는 arXiv 논문은 DOI 로 한 번 더 확인
    mapPool(withArxiv, 6, async (c) => {
      const header = await cache.through(`h:${c.arxivId}`, () => fetchArxivHeader(c.arxivId));
      await check(c, header || pickAffiliation(header, await lookup(c.doi || `10.48550/arXiv.${c.arxivId}`)));
    }, signal),
    mapPool(noArxiv, 4, async (c) => check(c, await lookup(c.doi)), signal),
  ]);
}

/**
 * partial(결과): 새 논문을 찾거나 활용 문구를 확인할 때마다 지금까지의 결과로 호출된다.
 * signal 로 취소하면 그때까지의 결과를 { cancelled: true } 와 함께 돌려준다 (기준 논문을 찾기 전이면 AbortError).
 */
export async function search({ fromYear, companies, dataset, apiKey, log: onLog, progress: onProgress, partial, signal, cache = createCache(memoryStore()) }) {
  const q = (path, p) => {
    const u = new URL('https://api.openalex.org' + path);
    for (const [k, v] of Object.entries(p)) u.searchParams.set(k, v);
    if (apiKey) u.searchParams.set('api_key', apiKey);
    return u.toString();
  };
  // 취소 뒤에 끝난 요청이 화면을 바꾸지 않게 한다
  const live = (f) => (...a) => { if (!signal?.aborted) f?.(...a); };
  const log = live(onLog), progress = live(onProgress);
  const state = { source: 'OpenAlex', scanned: 0, skipped: 0, failed: 0, found: [] };
  let ds = null;
  const snapshot = (extra) => ({ source: state.source, scanned: state.scanned, skipped: state.skipped, failed: state.failed + state.found.filter((f) => f.unchecked).length, results: state.found.map((f) => ({ ...f })), reference: { title: ds.refTitle, arxiv: ds.refArxiv }, keywords: ds.keywords, ...extra });
  const changed = live(() => partial?.(snapshot()));
  const hits0 = cache.hits;

  const run = async () => {
    ds = await resolveReference(dataset, q, log);
    const evidenceOf = async (f) => {
      const e = await cache.through(`e${EVIDENCE_VERSION}:${f.arxivId}:${ds.keywords.join('|')}`, () => fetchArxivEvidence(f.arxivId, ds.keywords));
      Object.assign(f, { evidence: e ?? null, pending: false, unchecked: e === undefined });
      changed();
    };
    const ctx = { fromYear, ds, matchers: buildMatchers(companies), q, apiKey, log, progress, state, changed, cache, evidenceOf, signal };
    try { await searchOpenAlex(ctx); }
    catch (e) {
      // OpenAlex 가 한도 소진·장애여도 오류로 끝내지 않고 대체 경로로 계속한다 (기준 논문 arXiv ID 가 있을 때)
      if (!ds.refArxiv) throw e;
      const why = e.budget ? L('무료 한도 소진', 'free quota exhausted') : L(e.i18n?.ko ?? e.message, e.i18n?.en ?? e.message);
      log(L(`OpenAlex 사용 불가 (${why.ko}). Semantic Scholar + arXiv 본문으로 전환합니다.`, `OpenAlex unavailable (${why.en}). Switching to Semantic Scholar + arXiv papers.`));
      Object.assign(state, { source: L('Semantic Scholar + arXiv 본문·DOI 소속 조회', 'Semantic Scholar + arXiv papers / DOI affiliation lookup'), scanned: 0, skipped: 0, failed: 0, found: [] });
      await searchFallback(ctx);
    }
    // 회사 매칭된 논문에 한해 arXiv 전문에서 데이터셋 활용 근거 문장 추출 (실패해도 결과는 유지)
    const rest = state.found.filter((f) => f.pending);
    if (rest.length) log(L(`원문에서 데이터셋 활용 문구 확인 중: ${rest.length}건`, `Looking for dataset usage statements in the full text: ${rest.length}`));
    let n = 0;
    await mapPool(rest, 4, async (f) => { await evidenceOf(f); progress(0.6 + 0.4 * (++n / rest.length)); }, signal);
    const reused = cache.hits - hits0;
    if (reused) log(L(`이전에 조회해 저장해 둔 정보 ${reused}건을 재사용했습니다.`, `Reused ${reused} lookups saved from earlier searches.`));
  };
  try { await abortable(run(), signal); }
  catch (e) { if (signal?.aborted && ds) return snapshot({ cancelled: true }); throw e; }
  progress(1);
  return snapshot();
}

// 같은 논문(제목·arXiv ID·DOI 중 하나가 같음)의 출판본과 preprint 를 합친다: 출판본을 대표로 두되 arXiv 본문에서 얻은 근거·소속은 유지한다.
export function dedupe(items) {
  const keysOf = (it) => [`t:${norm(it.title)}`, it.arxivId && `a:${it.arxivId}`, it.doi && `d:${it.doi.toLowerCase()}`].filter(Boolean);
  const byKey = new Map(), groups = new Set();
  for (const it of items) {
    let g = { keys: new Set(keysOf(it)), item: it };
    for (const prev of new Set([...g.keys].map((k) => byKey.get(k)).filter(Boolean))) { // 여러 묶음과 겹치면 모두 하나로
      const [win, other] = !prev.item.venueInfo.official && g.item.venueInfo.official ? [g.item, prev.item] : [prev.item, g.item];
      g = { keys: new Set([...prev.keys, ...g.keys]), item: { ...win, arxivId: win.arxivId || other.arxivId || null, evidence: win.evidence || other.evidence || null, pending: !(win.evidence || other.evidence) && !!(win.pending || other.pending), companies: [...new Set([...(win.companies || []), ...(other.companies || [])])] } };
      groups.delete(prev);
    }
    groups.add(g);
    for (const k of g.keys) byKey.set(k, g);
  }
  return [...groups].map((g) => g.item).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}
