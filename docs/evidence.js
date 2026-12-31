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

const USE_HINT = /evaluat|benchmark|tasks?\b|datasets?|train|test|results?|experiment|fine-?tun/i;

// 저자가 직접 사용했다는 표현("we evaluate…", "trained on…")이 키워드와 같은 문장에 있어야 활용 문구 후보로 본다.
const VERB = '(?:evaluat|us(?:e[sd]?|ing)\\b|train|test(?:ed|ing|s)?\\b|fine-?tun|report|benchmark|experiment|conduct|adopt|employ|achiev|outperform|obtain)';
const USED = [new RegExp(`\\b(?:we|our)\\b[^.;]*\\b${VERB}`, 'i'), /\b(?:evaluated|trained|tested|fine-?tuned|benchmarked|validated)\s+(?:on|using|with)\b/i, /\b(?:experiments?|evaluations?|results?)\s+on\b/i];
export const isUsageSentence = (s) => USED.some((re) => re.test(s));

/** level: used(활용 문구 후보) / mentioned(언급만) / none(참고문헌 외 본문에 언급 없음) */
export function extractEvidence(text, keywords, maxSnippets = 2) {
  const re = keywordRegex(keywords);
  const refIdx = text.lastIndexOf('\nReferences');
  const body = refIdx > text.length * 0.3 ? text.slice(0, refIdx) : text;
  const sentences = body.replace(/\n+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z“"(])/);
  const hits = sentences.filter((s) => re.test(s) && s.length > 25 && s.length < 600);
  const mentions = (body.match(new RegExp(re.source, 'gi')) || []).length;
  const scored = hits
    .map((s) => ({ s: s.trim(), score: (USE_HINT.test(s) ? 2 : 0) + (/we (evaluate|use|train|test|report|conduct)/i.test(s) ? 2 : 0) + (/\d+\s+(tasks|datasets)/i.test(s) ? 1 : 0) + (isUsageSentence(s) ? 10 : 0) }))
    .sort((a, b) => b.score - a.score);
  const level = scored.some((x) => isUsageSentence(x.s)) ? 'used' : mentions ? 'mentioned' : 'none';
  return { level, mentions, snippets: scored.slice(0, maxSnippets).map((x) => x.s) };
}

export function authorBlock(text) {
  const mk = /arXiv:\d{4}\.\d{4,5}v?\d* \[/.exec(text.slice(0, 8000));
  const rest = text.slice(mk ? mk.index : 0, (mk ? mk.index : 0) + 6000);
  const m = /\n\s*Abstract[.:]?\s*(\n|$)/i.exec(rest);
  return m && m.index > 0 ? rest.slice(0, m.index) : rest.slice(0, 1800);
}

const cleanId = (id) => String(id).replace(/^arxiv:/i, '').replace(/v\d+$/, '');

async function openHtml(id) {
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(`https://arxiv.org/html/${id}`, { signal: AbortSignal.timeout(45000) });
      if (res.ok) return res;
      if (res.status < 500 && res.status !== 429) return null; // HTML 판이 없는 논문(404 등)
    } catch { /* 재시도 */ }
    await sleep(1500 * 2 ** i);
  }
  return null;
}

/** 저자·소속 헤더만 필요하므로 응답 스트림을 초록 직후까지만 읽고 끊는다 (논문당 수십 KB). 실패 시 null */
export async function fetchArxivHeader(arxivId, { limit = 80000 } = {}) {
  const res = await openHtml(cleanId(arxivId));
  if (!res) return null;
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
    return authorBlock(htmlToText(html));
  } catch { return null; }
}

/** 전문을 받아 근거 문장 추출 (회사 매칭된 논문에만 사용). 실패 시 null */
export async function fetchArxivEvidence(arxivId, keywords) {
  const res = await openHtml(cleanId(arxivId));
  if (!res) return null;
  try { return extractEvidence(htmlToText(await res.text()), keywords); } catch { return null; }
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
