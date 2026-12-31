// 외부 서비스를 실제로 한 번씩 호출해, 앱이 의존하는 응답 형식이 그대로인지 확인한다.  npm run live
// 호출 제한(429)이나 일시적 연결 실패는 형식 변경이 아니므로 경고로만 남긴다.
import { fetchArxivHeader, fetchArxivEvidence } from '../docs/evidence.js';
import { openAlexAffiliation, crossrefAffiliation } from '../docs/affiliation.js';

const PAPER = '2401.00368'; // Microsoft 연구진의 논문, 본문에 "We evaluate … on the MTEB benchmark" 가 있다
const busy = (why) => Object.assign(new Error(why), { busy: true });
async function get(url) {
  let r;
  try { r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { Origin: 'https://example.github.io' } }); } catch (e) { throw busy(e.cause?.code || e.message); }
  if (r.status === 429 || r.status >= 500) throw busy(`HTTP ${r.status}`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  if (!r.headers.get('access-control-allow-origin')) throw new Error('CORS header is gone (the static app cannot call it)');
  return r;
}
const expect = (ok, what) => { if (!ok) throw new Error(what); };
const checks = {
  'arXiv affiliation': async () => { await get(`https://arxiv.org/html/${PAPER}`); const h = await fetchArxivHeader(PAPER); if (h === undefined) throw busy('no response'); expect(/Microsoft/.test(h || ''), `affiliation not found in: ${String(h).slice(0, 200)}`); },
  'arXiv usage sentence': async () => { const e = await fetchArxivEvidence(PAPER, ['MTEB']); if (e === undefined) throw busy('no response'); expect(e?.level === 'used', `level is ${e?.level}`); },
  'Semantic Scholar citations': async () => {
    const r = await (await get('https://api.semanticscholar.org/graph/v1/paper/arXiv:2307.16648/citations?fields=title,year,venue,publicationVenue,publicationDate,externalIds,journal,openAccessPdf&limit=100&offset=0')).json();
    expect(r.data?.length > 50 && r.data.every((x) => x.citingPaper && 'title' in x.citingPaper) && r.data.some((x) => x.citingPaper.externalIds?.ArXiv), 'unexpected citation format');
  },
  'OpenAlex by DOI': async () => { const w = await (await get('https://api.openalex.org/works/doi:10.18653%2Fv1%2F2023.eacl-main.148?select=id,authorships')).json(); expect(openAlexAffiliation(w).length > 5, 'no affiliation'); },
  'Crossref by DOI': async () => { const w = await (await get('https://api.crossref.org/works/10.1145%2F3292500.3330701')).json(); expect(/Preferred Networks/.test(crossrefAffiliation(w.message)), 'no affiliation'); },
};
let failed = 0;
for (const [name, run] of Object.entries(checks)) {
  for (let i = 0; ; i++) {
    try { await run(); console.log(`ok    ${name}`); break; } catch (e) {
      if (e.busy && i < 4) { await new Promise((r) => setTimeout(r, 5000 * (i + 1))); continue; }
      if (e.busy) console.log(`${process.env.CI ? '::warning::' : 'warn  '}${name}: ${e.message}`); else { failed++; console.log(`${process.env.CI ? '::error::' : 'FAIL  '}${name}: ${e.message}`); }
      break;
    }
  }
}
process.exit(failed ? 1 : 0);
