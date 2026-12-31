import { fetchText } from './http.js';
import { htmlToText, htmlToBody, authorBlock, extractEvidence } from '../docs/evidence.js';

// 추출 규칙은 정적 웹앱과 같은 모듈을 쓴다. 아래 fetchArxivEvidence 만 서버용(재시도 포함)으로 대체한다.
export * from '../docs/evidence.js';

/** arXiv HTML 본문을 받아 헤더(저자·소속)와 근거 문장을 반환. 실패 시 null */
export async function fetchArxivEvidence(arxivId, keywords) {
  const id = arxivId.replace(/^arxiv:/i, '').replace(/v\d+$/, '');
  try {
    const html = await fetchText(`https://arxiv.org/html/${id}`, { retries: 2, timeoutMs: 45000 });
    return { header: authorBlock(htmlToText(html)), ...extractEvidence(htmlToBody(html), keywords) };
  } catch {
    return null;
  }
}
