// 브라우저용 arXiv 본문 처리. arxiv.org/html 은 CORS(access-control-allow-origin: *)를 허용하므로
// 서버 없이도 저자·소속 블록과 데이터셋 활용 근거 문장을 읽을 수 있다. 순수 함수는 서버(lib/evidence.js)도 그대로 가져다 쓴다.
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&apos;': "'" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function htmlToText(html) {
  return html
    .replace(/<section[^>]*ltx_bibliography[\s\S]*?<\/section>/gi, ' ') // 참고문헌의 논문 제목이 활용 근거로 잡히지 않게 제거
    .replace(/<(script|style|svg|math)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|h\d|li|tr|section|br)>/gi, '\n')
    .replace(/<[^>]*>?/g, ' ') // 스트리밍으로 잘린 마지막 태그도 제거
    .replace(/&(amp|lt|gt|quot|#39|nbsp|apos);/g, (m) => ENTITIES[m])
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/[ \t ]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

export function keywordRegex(keywords) {
  const esc = keywords.filter(Boolean).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(esc.join('|'), 'i');
}

/** 활용 문구 추출용 본문: 원본 HTML 의 줄바꿈은 문장 중간일 수 있으므로 공백으로 바꾸고, 문단·제목 경계만 줄바꿈으로 남긴다 */
export const htmlToBody = (html) => htmlToText(html.replace(/\s*\n\s*/g, ' '));

// 활용 근거는 캐시에 저장된다. 아래 판정·추출 규칙을 바꾸면 이 값을 올려야 저장된 옛 판정을 다시 계산한다.
export const EVIDENCE_VERSION = 1;

// ── 활용 문구 판정: 저자가 데이터셋을 "직접 사용했다"는 문장만 인정한다. 데이터셋 이름은 KWD 로 치환해 두고 앞뒤 위치를 본다. ──
const rx = (src) => new RegExp(src.replace(/~/g, '(?:(?!\\.\\s)[^;])*?'), 'i'); // ~ : 같은 문장·절 안의 임의 구간
const VERB = '(?:evaluat|us(?:e[sd]?|ing)\\b|train|test(?:ed|ing|s)?\\b|fine-?tun|report|benchmark(?:ed|ing)\\b|experiment|conduct|adopt|employ|appl(?:y|ied)\\b|achiev|outperform|obtain|assess|measur|compar)';
const SUP = '\\b(?:top|best|highest|leading|leader|leads?|rank(?:s|ed|ing)?|competitive|superior|strong(?:est)?|state\\s?-\\s?of\\s?-\\s?the\\s?-\\s?art|sota|promising|impressive|(?:high|top|best)-\\w+)\\b';
const MODELS = '(?:models?|encoders?|embedders?|embeddings?|LL?Ms?|performers?|retrievers?)';
const USED = [
  `\\b(?:we|our)\\b~\\b${VERB}~KWD`,
  '\\bwe (?:also |further |then )?benchmark\\b~KWD',
  `\\b(?:for|on|in|using|across|with)\\b[^,]*KWD[^,]*,\\s*(?:we|our)\\b~\\b${VERB}`,
  '\\b(?:evaluated|trained|tested|fine-?tuned|benchmarked|validated|assessed)\\s+(?:on|using|with|against)\\b~KWD',
  '\\b(?:experiments?|evaluations?|results?)\\s+on\\b~KWD',
  '\\b(?:outperformed|improved|increased|reduced)\\b~\\bon\\b~KWD',
].map(rx);
// 표·그림 설명, 또는 저자 모델의 성적: 순위 표현이 함께 있어도 활용으로 본다
const OWN_RESULT = [
  '\\b(?:table|figure|fig\\.?|tab\\.?)\\s*\\w+\\b~\\b(?:compar|report|show|present|summari)\\w*~\\bon\\b~KWD',
  '^(?:table|figure|fig\\.?|tab\\.?)\\s*\\w+\\s*[:.]~KWD~\\b(?:results?|scores?|performance)\\b',
  '\\b(?:we|our(?:\\s[\\w.-]+){1,5}?)\\s(?:\\w+\\s){0,2}(?:achiev|outperform|obtain|reach|attain|set)\\w*~KWD',
].map(rx);
const SELECTED = rx(`\\b(?:select|chose|choos|pick)\\w*~KWD|\\b${MODELS}\\b[^.,;]{0,20}\\bfrom\\b~KWD|\\b(?:which|that)\\s(?:\\w+\\s){0,3}(?:achiev|rank|scor|obtain|perform)\\w*~KWD`);
const RANKED = rx(`${SUP}~KWD`), LEADERBOARD = /KWD[^,.;]{0,40}\bleader\s?board/i;
const DIRECT_EVAL = rx(`\\b(?:we|our)\\b~\\b(?:evaluat|test|benchmark|compar|assess|measur)\\w*~\\b(?:on|using|across)\\b(?:(?!\\bfrom\\b)[^.;])*KWD`);
// 비교·비유 대상, 사용하지 않았다는 서술, 다른 연구의 소개
const NOT_USED = [
  '\\b(?:similar to|inspired by|motivated by|unlike|in contrast to|mirroring|analogous to)\\s+(?:[\\w-]+\\s+){0,8}?KWD',
  '\\b(?:(?:do|did|does|is|are|was|were)\\s+not(?! only)|instead of|rather than|exclud\\w+|omit\\w*)\\b[^,;]{0,60}KWD',
  '^(?:(?!\\b(?:we|our)\\b).)*\\b(?:et al\\.?|(?:recent|prior|previous|existing) (?:works?|stud(?:y|ies)|models?|methods?))~KWD',
].map(rx);

const ABBR = '(?:al|Figs?|Tabs?|Secs?|Eqs?|App|vs|cf|e\\.g|i\\.e|resp)';
// 인용 표기와 약어의 마침표를 지우고 데이터셋 이름을 KWD 로 바꾼다. 인용 괄호 안에 이름이 있으면 이름만 남긴다.
function normalizeSentence(s, re) {
  return s.replace(new RegExp(`\\w*(?:${re.source})`, 'gi'), 'KWD')
    .replace(/\([^()]*\b(?:19|20)\d\d[a-z]?\b[^()]*\)|\[[^\][]*\d[^\][]*\]/g, (m) => (m.includes('KWD') ? ' KWD ' : ' '))
    .replace(new RegExp(`\\b(${ABBR})\\.(?=\\s)`, 'gi'), '$1')
    .replace(/\s+/g, ' ').trim();
}
export function isUsageSentence(sentence, re) {
  const s = normalizeSentence(sentence, re);
  if (NOT_USED.some((r) => r.test(s))) return false;
  const selected = SELECTED.test(s);
  if (!selected && OWN_RESULT.some((r) => r.test(s))) return true;
  if (LEADERBOARD.test(s) || selected) return false;
  if (RANKED.test(s) && !DIRECT_EVAL.test(s)) return false;
  return USED.some((r) => r.test(s));
}

// "et al. (2023)", "Fig. 3" 의 마침표에서는 문장을 끊지 않는다
const SENTENCE_END = new RegExp(`(?<=[.!?])(?<!\\b${ABBR}\\.)\\s+(?=[A-Z“"(])`);
const MAX_SENTENCE = 500;
// 표처럼 긴 줄은 버리지 않고 데이터셋 이름 주변만 남긴다
function clip(s, re) {
  if (s.length <= MAX_SENTENCE) return s;
  const from = Math.max(0, Math.min(re.exec(s).index - MAX_SENTENCE / 2, s.length - MAX_SENTENCE));
  const part = s.slice(from, from + MAX_SENTENCE);
  return (from ? '… ' + part.replace(/^\S*\s/, '') : part) + (from + MAX_SENTENCE < s.length ? ' …' : '');
}

/** level: used(활용 문구 후보) / mentioned(언급만) / none(참고문헌 외 본문에 언급 없음) */
export function extractEvidence(text, keywords, maxSnippets = 2) {
  const re = keywordRegex(keywords);
  const refIdx = text.lastIndexOf('\nReferences');
  const body = refIdx > text.length * 0.3 ? text.slice(0, refIdx) : text;
  const mentions = (body.match(new RegExp(re.source, 'gi')) || []).length;
  const hits = [...new Set(body.split('\n').flatMap((line) => line.split(SENTENCE_END)).map((s) => s.trim()).filter((s) => re.test(s)))];
  const scored = hits.map((s) => {
    const used = isUsageSentence(s, re);
    // 활용 문장 > 저자가 직접 평가했다는 문장 > 과제·데이터셋 수가 적힌 문장. 제목·표 조각처럼 문장이 아닌 것은 뒤로 보낸다.
    return { used, s: clip(s, re), score: (used ? 10 : 0) + (/\bwe (?:\w+ )?(evaluate|use|train|test|report|conduct)/i.test(s) ? 2 : 0) + (/\d+\s+(?:\w+\s)?(tasks|datasets)/i.test(s) ? 1 : 0) + (/[.!?]$/.test(s) ? 2 : 0) - (s.length > MAX_SENTENCE ? 1 : 0) };
  }).sort((a, b) => b.score - a.score);
  const level = scored.some((x) => x.used) ? 'used' : mentions ? 'mentioned' : 'none';
  // 활용 문장이 있으면 그것만 보여 준다 (관련 연구 소개 문장이 근거로 섞이지 않게)
  return { level, mentions, snippets: scored.filter((x) => level !== 'used' || x.used).slice(0, maxSnippets).map((x) => x.s) };
}

// 저장된 저자 블록의 버전. 아래 추출 규칙을 바꾸면 올린다.
const HEADER_VERSION = 2;
export const headerKey = (arxivId) => `h${HEADER_VERSION}:${arxivId}`;
/** 저장된 검색 결과가 지금 규칙으로 만든 것인지 확인하는 값 */
export const RULES_VERSION = `${EVIDENCE_VERSION}.${HEADER_VERSION}.1`; // 마지막 숫자: 회사 판별(companies.js)·학회 분류(venue.js) 규칙

// 회사 이름이 있어도 소속이 아닌 문장: 연구비·수상, "이 논문은 그 회사와 관계없다"
const NOT_AFFILIATION = /\b(?:grants?|awards?|awarded|fellowships?|funded|funding|sponsor\w*|supported by|gifts?|donat\w+)\b|\bnot\s+(?:\w+\s+)?(?:associated|affiliated|related|connected)\b/i;
/** arXiv HTML → 저자·소속 블록. 논문 제목("Benchmarking Google Embeddings")과 초록 이후의 본문은 소속이 아니므로 뺀다 */
export function headerText(html) {
  const cut = html.search(/<(?:div|section)[^>]*\bltx_(?:abstract|section)\b/i);
  const top = (cut > 0 ? html.slice(0, cut) : html).replace(/<h1[^>]*\bltx_title_document\b[\s\S]*?<\/h1>/i, '\n');
  return authorBlock(htmlToText(top)).split('\n').flatMap((l) => l.split(/(?<=[a-z)]\.)\s+(?=[A-Z])/)).filter((l) => !NOT_AFFILIATION.test(l)).join('\n');
}

export function authorBlock(text) {
  const mk = /arXiv:\d{4}\.\d{4,5}v?\d* \[/.exec(text.slice(0, 8000));
  const rest = text.slice(mk ? mk.index : 0, (mk ? mk.index : 0) + 6000);
  const m = /\n\s*Abstract[.:]?\s*(\n|$)/i.exec(rest);
  return m && m.index > 0 ? rest.slice(0, m.index) : rest.slice(0, 1800);
}

const cleanId = (id) => String(id).replace(/^arxiv:/i, '').replace(/v\d+$/, '');

// 반환: 응답 / null = HTML 판이 없음(확정) / undefined = 일시적 실패(호출 제한·연결 오류 등, 캐시에 저장하면 안 됨)
async function openHtml(id) {
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(`https://arxiv.org/html/${id}`, { signal: AbortSignal.timeout(45000) });
      if (res.ok) return res;
      if (res.status < 500 && res.status !== 429) return null; // HTML 판이 없는 논문(404 등)
    } catch { /* 재시도 */ }
    await sleep(1500 * 2 ** i);
  }
  return undefined;
}

/** 저자·소속 헤더만 필요하므로 응답 스트림을 초록 직후까지만 읽고 끊는다 (논문당 수십 KB). 없으면 null, 일시적 실패면 undefined */
export async function fetchArxivHeader(arxivId, { limit = 80000 } = {}) {
  const res = await openHtml(cleanId(arxivId));
  if (!res) return res;
  try {
    const reader = res.body.getReader(), dec = new TextDecoder();
    let html = '';
    while (html.length < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      html += dec.decode(value, { stream: true });
      const i = html.indexOf('ltx_abstract');
      if (i >= 0 && html.length > i + 1500) break;
    }
    reader.cancel().catch(() => {});
    return headerText(html);
  } catch { return undefined; }
}

/** 전문을 받아 근거 문장 추출 (회사 매칭된 논문에만 사용). 없으면 null, 일시적 실패면 undefined */
export async function fetchArxivEvidence(arxivId, keywords) {
  const res = await openHtml(cleanId(arxivId));
  if (!res) return res;
  try { return extractEvidence(htmlToBody(await res.text()), keywords); } catch { return undefined; }
}

export const arxivIdFrom = (s = '') => (String(s).match(/arxiv(?:\.org\/(?:abs|pdf|html)\/|[:.]\s*)?(\d{4}\.\d{4,5})/i) || [])[1] || null;

/** 사용자가 입력한 기준 논문 ID 정규화: "2307.16648", "arXiv:2307.16648v2", "https://arxiv.org/abs/2307.16648", ".../pdf/2307.16648.pdf" 모두 허용 */
export function parseArxivId(s = '') {
  const t = String(s).trim();
  const bare = t.match(/^(?:arxiv:\s*)?(\d{4}\.\d{4,5})(?:v\d+)?$/i);
  return bare ? bare[1] : arxivIdFrom(t);
}

/** URL 경로에 arXiv ID 가 들어 있는 경우(huggingface.co/papers/2307.16648, alphaxiv.org/abs/…, arxiv.org/… 등)에서 ID 추출 */
export function arxivFromUrl(url = '') {
  const m = String(url).match(/\/(\d{2}(?:0[1-9]|1[0-2])\.\d{4,5})(?:v\d+)?(?:\.pdf)?(?=[/?#]|$)/);
  return m ? m[1] : arxivIdFrom(url);
}

// 데이터셋 URL 이 GitHub / Hugging Face(dataset·model·space) 저장소면 README 원문 주소 후보를 만든다.
export function readmeUrls(url) {
  const u = String(url);
  const gh = u.match(/github\.com\/([^/\s]+)\/([^/\s#?]+)/i);
  if (gh) { const repo = gh[2].replace(/\.git$/, ''); return ['README.md', 'readme.md'].map((f) => `https://raw.githubusercontent.com/${gh[1]}/${repo}/HEAD/${f}`); }
  const hf = u.match(/huggingface\.co\/((?:datasets|spaces)\/)?([^/\s#?]+)\/([^/\s#?]+)/i);
  if (hf && !/^(papers|docs|blog|models|collections|organizations|datasets|spaces)$/i.test(hf[2])) return [`https://huggingface.co/${hf[1] || ''}${hf[2]}/${hf[3]}/raw/main/README.md`];
  return [];
}
// README 본문에서 가장 많이 언급된 arXiv ID (링크, `arXiv:ID` 태그, `arXiv.ID` DOI 형식)
export function mostMentionedArxiv(text) {
  const counts = new Map();
  for (const x of String(text).matchAll(/arxiv(?:\.org\/(?:abs|pdf)\/|[:.])\s*(\d{4}\.\d{4,5})/gi)) counts.set(x[1], (counts.get(x[1]) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}
