// 브라우저용 arXiv 본문 처리. arxiv.org/html 은 CORS(access-control-allow-origin: *)를 허용하므로
// 서버 없이도 저자·소속 블록과 데이터셋 활용 근거 문장을 읽을 수 있다. (lib/evidence.js 의 순수 함수와 동일 로직)
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&apos;': "'" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function htmlToText(html) {
  return html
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

export function extractEvidence(text, keywords, maxSnippets = 2) {
  const re = keywordRegex(keywords);
  const refIdx = text.lastIndexOf('\nReferences');
  const body = refIdx > text.length * 0.3 ? text.slice(0, refIdx) : text;
  const sentences = body.replace(/\n+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z“"(])/);
  const hits = sentences.filter((s) => re.test(s) && s.length > 25 && s.length < 600);
  const mentions = (body.match(new RegExp(re.source, 'gi')) || []).length;
  const scored = hits
    .map((s) => ({ s: s.trim(), score: (USE_HINT.test(s) ? 2 : 0) + (/we (evaluate|use|train|test|report|conduct)/i.test(s) ? 2 : 0) + (/\d+\s+(tasks|datasets)/i.test(s) ? 1 : 0) }))
    .sort((a, b) => b.score - a.score);
  return { mentions, snippets: scored.slice(0, maxSnippets).map((x) => x.s) };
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
