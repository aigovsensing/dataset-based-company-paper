// 학회/저널 분류. arXiv 등 preprint 서버는 공식 학술대회가 아니므로 별도 표시한다.
// 위에서부터 처음 맞는 것을 쓴다. 이름이 비슷한 다른 학회(ICML ↔ ICMLA)가 걸리지 않도록 뒤에 다른 말이 이어지면 제외한다.
const END = '(?!\\s*(?:,|&|and\\b|for\\b|in\\b|with\\b))';
const KNOWN = [
  [/findings of the association|\bfindings of (?:the )?(?:acl|emnlp|naacl|eacl)\b/i, 'Findings of ACL'],
  [/transactions of the association for computational linguistics|\btacl\b/i, 'TACL'],
  [/\bsigir-ap\b|information retrieval in the asia pacific/i, 'SIGIR-AP'],
  [/\bsigir forum\b/i, 'SIGIR Forum'],
  [/\bictir\b|theory of information retrieval/i, 'ICTIR'],
  [new RegExp(`international conference on learning representations${END}|\\biclr\\b`, 'i'), 'ICLR'],
  [/neural information processing systems|\bneurips\b|\bnips\b/i, 'NeurIPS'],
  [new RegExp(`international conference on machine learning${END}|\\bicml\\b`, 'i'), 'ICML'],
  [/empirical methods in natural language processing|\bemnlp\b/i, 'EMNLP'],
  [/north american chapter|\bnaacl\b/i, 'NAACL'],
  [/european chapter of the association for computational linguistics|\beacl\b/i, 'EACL'],
  [/asia-?\s?pacific chapter of the association|\baacl\b/i, 'AACL'],
  [/annual meeting of the association for computational linguistics|\bacl\b/i, 'ACL'],
  [new RegExp(`\\bcoling\\b|international conference on computational linguistics${END}`, 'i'), 'COLING'],
  [/language resources and evaluation conference|conference on language resources and evaluation|\blrec\b/i, 'LREC'],
  [/conference on language modeling|\bcolm\b/i, 'COLM'],
  [/computational natural language learning|\bconll\b/i, 'CoNLL'],
  [/research and development in information retrieval|\bsigir\b/i, 'SIGIR'],
  [/european conference on (?:information retrieval|ir research)|\becir\b/i, 'ECIR'],
  [/\bcikm\b|conference on information (?:and|&) knowledge management/i, 'CIKM'],
  [/web search and data mining|\bwsdm\b/i, 'WSDM'],
  [/conference on recommender systems|\brecsys\b/i, 'RecSys'],
  [/\becml\b|\bpkdd\b|european conference on machine learning/i, 'ECML PKDD'],
  [/\bpakdd\b|pacific-asia conference on knowledge discovery/i, 'PAKDD'],
  [/\bkdd\b|(?:sigkdd|^)[^]*knowledge discovery (?:and|&) data mining/i, 'KDD'],
  [/international conference on data mining\b|\bicdm\b/i, 'ICDM'],
  [/\bweb conference\b(?<!semantic web conference)|world wide web(?! internet)|\bwww\b/i, 'WWW'],
  [/international joint conference on artificial intelligence|\bijcai\b/i, 'IJCAI'],
  [/\baaai\b/i, 'AAAI'],
  [/european conference on artificial intelligence|\becai\b/i, 'ECAI'],
  [/artificial intelligence and statistics|\baistats\b/i, 'AISTATS'],
  [/uncertainty in artificial intelligence|\buai\b/i, 'UAI'],
  [/winter conference on applications of computer vision|\bwacv\b/i, 'WACV'],
  [/^(?:(?!international conference on (?!computer vision)).)*computer vision and pattern recognition|\bcvpr\b/i, 'CVPR'],
  [/european conference on computer vision|\beccv\b/i, 'ECCV'],
  [new RegExp(`(?:ieee|ieee/cvf) international conference on computer vision${END}|\\biccv\\b`, 'i'), 'ICCV'],
  [/\bacm international conference on multimedia\b(?! retrieval| and| asia)|\bacm multimedia\b/i, 'ACM MM'],
  [/human factors in computing systems/i, 'CHI'],
  [/\binterspeech\b/i, 'Interspeech'],
  [/acoustics, speech,? and signal processing|\bicassp\b/i, 'ICASSP'],
  [/joint conference on neural networks?\b|\bijcnn\b/i, 'IJCNN'],
  [/fairness, accountability,? and transparency|\bfacct\b/i, 'FAccT'],
  [/\bsigmod\b|management of data\b/i, 'SIGMOD'],
  [/\bvldb\b/i, 'VLDB'],
  [/(?:international|european|extended) semantic web conference|workshop on the semantic web$/i, 'Semantic Web Conference'],
  [/trans(?:actions|\.)? (?:on )?mach(?:ine|\.)? learn(?:ing|\.)? res(?:earch|\.)?|\btmlr\b/i, 'TMLR'],
  [/journal of machine learning research|\bj\. mach\. learn\. res\.|\bjmlr\b/i, 'JMLR'],
  [/trans(?:actions|\.)? (?:on )?inf(?:ormation|\.)? syst(?:ems|\.)?$/i, 'TOIS'],
];
const PREPRINTS = [
  [/\barxiv\b|\bcorr\b/i, 'arXiv'], [/biorxiv/i, 'bioRxiv'], [/medrxiv/i, 'medRxiv'], [/techrxiv/i, 'TechRxiv'], [/psyarxiv/i, 'PsyArXiv'], [/chemrxiv/i, 'ChemRxiv'],
  [/\bssrn\b|social science research network/i, 'SSRN'], [/research ?square/i, 'Research Square'], [/zenodo/i, 'Zenodo'], [/authorea/i, 'Authorea'], [/preprints(?:\.org)?$|^preprint/i, 'Preprints.org'],
  [/\bosf\b|open science framework/i, 'OSF'], [/\bhal\b.*archive|^hal$/i, 'HAL'], [/rxiv\b/i, ''], [/preprint/i, ''],
];
// 학회 이름이 들어 있어도 본 학회가 아닌 것. ISWC 는 Semantic Scholar 가 "International Workshop on the Semantic Web" 으로 적는다.
const WORKSHOP = /\bworkshops?\b(?! on the semantic web$)|\w@\w|\b(?:fall|spring|summer) symposi/i;

// 학회 이름이 비어 있을 때 DOI 로 알 수 있는 preprint 서버
const PREPRINT_DOI = [
  [/^10\.36227\//, 'TechRxiv'], [/^10\.22541\//, 'Authorea'], [/^10\.(?:31219|17605)\/osf/i, 'OSF'], [/^10\.31234\//, 'PsyArXiv'], [/^10\.35542\//, 'EdArXiv'], [/^10\.2139\/ssrn/i, 'SSRN'],
  [/^10\.21203\//, 'Research Square'], [/^10\.20944\//, 'Preprints.org'], [/^10\.(?:1101|64898)\/\d{4}\./, 'bioRxiv / medRxiv'], [/^10\.5281\//, 'Zenodo'], [/^10\.26434\//, 'ChemRxiv'],
];

/**
 * @param {{name?:string, type?:string}} v  type: conference | journal | repository | ...
 * @param {{doi?:string, arxivId?:string}} [paper] 학회 이름이 없을 때 발표처를 짐작할 근거
 */
export function classifyVenue(v = {}, { doi = '', arxivId = '' } = {}) {
  const name = (v.name || '').replace(/&(?:amp;)+/g, '&').trim();
  if (!name && doi && !arxivId && !/arxiv/i.test(doi)) {
    const server = (PREPRINT_DOI.find(([re]) => re.test(doi)) || [])[1];
    return server ? { kind: 'preprint', name: server, abbr: server, official: false } : { kind: 'unknown', name: doi, abbr: `DOI ${doi}`, official: false, unknown: true };
  }
  const pre = PREPRINTS.find(([re]) => re.test(name));
  if (!name || pre || v.type === 'repository') {
    return { kind: 'preprint', name: name || 'arXiv', abbr: pre ? pre[1] || name : name || 'arXiv', official: false };
  }
  const workshop = WORKSHOP.test(name);
  const abbr = workshop ? '' : (KNOWN.find(([re]) => re.test(name)) || [])[1] || '';
  const kind = v.type === 'journal' ? 'journal' : v.type === 'conference' ? 'conference' : abbr ? 'conference' : 'unknown';
  return { kind, name, abbr: abbr || name, official: true, ...(workshop ? { workshop: true } : {}) };
}
