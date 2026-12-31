// E2E 용 가짜 외부 API. 정적 버전은 Chrome 이 보내는 요청을, 서버 버전은 Node 의 fetch 를 이 응답으로 대신한다 (인터넷 불필요).
const page = (id, who, body) => `<html><body><nav>Abstract</nav><div>arXiv:${id}v1 [cs.CL]</div><h1>T</h1><div class="ltx_authors">${who}</div>
<div class="ltx_abstract"><h6>Abstract</h6><p>${'We study embeddings. '.repeat(100)}</p></div><section><h2>4 Experiments</h2><p>${body}</p></section>
<section id="bib" class="ltx_bibliography"><h2>References</h2><ul><li>FooBench: a benchmark.</li></ul></section></body></html>`;
const USED = 'We evaluate our model on the FooBench benchmark ( Kim et al., 2023 ) .';
const PICKED = 'We choose several models that are competitive on the FooBench leaderboard.';
const paper = (n, title, date, ids, venue = 'arXiv.org') => ({ citingPaper: { paperId: `p${n}`, title, year: +date.slice(0, 4), publicationDate: date, venue, externalIds: ids } });

const LIST = [
  paper(1, 'Alpha Embeddings', '2024-06-01', { ArXiv: '2406.00001' }, 'International Conference on Learning Representations'),
  paper(2, 'Beta <b>Retrieval</b>', '2024-05-01', { ArXiv: '2405.00002' }),
  paper(3, 'Gamma Search', '2024-04-01', { ArXiv: '2404.00003' }),
  paper(4, 'Delta University Study', '2024-03-01', { ArXiv: '2403.00004' }),
  paper(5, 'Epsilon Journal Paper', '2024-02-01', { DOI: '10.1/eps' }, 'Nature'),
  paper(6, 'Zeta Unknown', '2024-01-01', {}),
  ...Array.from({ length: 24 }, (_, i) => paper(10 + i, `Bulk Paper ${i + 1}`, `2023-${String(1 + (i % 12)).padStart(2, '0')}-10`, { ArXiv: `2301.${String(10000 + i)}` })),
];
const PAGES = {
  '2406.00001': page('2406.00001', 'Jane Doe, NVIDIA', USED), '2405.00002': page('2405.00002', 'John Roe, IBM Research', PICKED),
  '2404.00003': page('2404.00003', 'Ann Lee, Google Research', 'We study search.'), '2403.00004': page('2403.00004', 'Bob, Some University', USED),
};

/** url → { status, type, body } | 'hang'(응답 없음) */
export function respond(url) {
  const json = (o, status = 200) => ({ status, type: 'application/json', body: JSON.stringify(o) });
  if (url.includes('api.openalex.org')) { // 실제처럼 단건 조회는 되고 목록 조회만 한도가 소진된 상태
    if (url.includes(encodeURIComponent('10.1/eps'))) return json({ authorships: [{ raw_affiliation_strings: ['Amazon Web Services'] }] });
    if (url.includes('/doi:10.48550')) return json({ id: 'https://openalex.org/W1', title: 'FooBench' });
    return { status: 429, type: 'text/plain', body: 'Insufficient budget' };
  }
  if (url.includes('/citations')) {
    if (url.includes('2307.00404')) return json({ error: 'not found' }, 404);
    if (url.includes('2307.00003')) return json({ data: [LIST[0], paper(8, 'Server Trouble', '2024-01-03', { ArXiv: '2401.00008' })] });
    return json({ data: url.includes('2307.00002') ? [...LIST.slice(0, 3), paper(9, 'Never Answers', '2024-01-02', { ArXiv: '2401.00009' })] : LIST });
  }
  const m = url.match(/arxiv\.org\/html\/(.+)$/);
  if (m) {
    if (m[1] === '2401.00009') return 'hang';
    if (m[1] === '2401.00008') return { status: 503, type: 'text/html', body: '' };
    const body = PAGES[m[1]] || (m[1].startsWith('2301.') ? page(m[1], 'Team, Microsoft Research', USED) : null);
    return body ? { status: 200, type: 'text/html', body } : { status: 404, type: 'text/html', body: '' };
  }
  return json({}, 404);
}
