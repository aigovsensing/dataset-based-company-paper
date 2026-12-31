// 실제 논문에서 확인한 회사 판별·학회 분류 사례. 규칙을 바꿀 때 예전 오류가 되살아나지 않게 한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalize, buildMatchers, matchCompanies } from '../docs/lib.js';
import * as server from '../lib/companies.js';
import { headerText, headerKey } from '../docs/evidence.js';
import { classifyVenue } from '../docs/venue.js';
import { createDoiLookup } from '../docs/affiliation.js';

const list = JSON.parse(readFileSync(new URL('../data/major-company-list.json', import.meta.url), 'utf8'));
const ms = buildMatchers(normalize(list)), match = (t) => matchCompanies(t, ms);

test('회사 판별: 회사가 아닌 낱말은 잡지 않는다', () => {
  for (const t of ['Kristine Lan, MS', 'Jackson, MS 39216', 'A Meta-Analysis of Ontology Learning', 'Marybeth Fair', 'More Fair and Transparent', 'meta learning group', 'Institute of Artificial Intelligence']) assert.deepEqual(match(t), [], t);
});
test('회사 판별: 실제 소속 표기는 모두 잡는다', () => {
  for (const t of ['Affiliation: Meta', 'Meta FAIR', 'FAIR at Meta', 'Meta Inc', 'AI at Meta', 'Work done at Meta', 'META', 'jane@meta.com', 'jane@ai.meta.com', 'Facebook AI Research', 'FAIR, Paris']) assert.deepEqual(match(t), ['META'], t);
  for (const t of ['Microsoft Research Asia', 'microsoft', 'jane@microsoft.com']) assert.deepEqual(match(t), ['MS'], t);
  assert.deepEqual(match('IBM Research and Intel Labs'), ['IBM', 'Intel']);
});
test('회사 판별: 다른 별칭이 없는 두 글자 이름은 그대로 쓴다', () => {
  const only = (name, t) => matchCompanies(t, buildMatchers(normalize([{ name }])));
  assert.deepEqual(only('LG', 'LG AI Research'), ['LG']); assert.deepEqual(only('MS', 'MS Research'), ['MS']);
});
test('회사 판별은 정적·서버 버전이 같은 코드를 쓴다', () => assert.equal(server.matchCompanies, matchCompanies));

const page = (title, authors, rest = '<div class="ltx_abstract"><h6>Abstract</h6><p>We use OpenAI models.</p></div>') => `<article><h1 class="ltx_title ltx_title_document">${title}</h1><div class="ltx_authors">${authors}</div>${rest}</article>`;
test('저자 블록: 논문 제목·초록·연구비 문장은 소속이 아니다', () => {
  const h = headerText(page('Benchmarking Google Embeddings', '<p>Jane Doe</p><p>Cornell University</p><p>The authors are partially supported by NSF grants and the 2020 IBM Academic Award.</p><p>This work is not associated with Amazon.</p>'));
  assert.match(h, /Cornell University/); assert.deepEqual(match(h), []);
});
test('저자 블록: 초록이 없으면 첫 절 앞까지만 읽는다', () => {
  const h = headerText(page('A Study', '<p>Jane Doe</p><p>Sony AI</p>', '<section class="ltx_section"><h2>1 Introduction</h2><p>Microsoft () defines it.</p></section>'));
  assert.deepEqual(match(h), ['Sony']);
});
test('저자 블록 규칙이 바뀐 캐시는 다시 쓰지 않는다', () => assert.notEqual(headerKey('2401.00001'), 'h:2401.00001'));

test('학회 분류: preprint 서버는 공식 발표처가 아니다', () => {
  for (const name of ['Research Square', 'Social Science Research Network', 'bioRxiv', 'medRxiv', 'Preprints.org', 'Zenodo (CERN European Organization for Nuclear Research)', 'arXiv.org', '']) assert.equal(classifyVenue({ name, type: 'journal' }).official, false, name);
  assert.equal(classifyVenue({ name: '' }, { doi: '10.36227/techrxiv.1.v1' }).abbr, 'TechRxiv');
  assert.equal(classifyVenue({ name: '' }, { doi: '10.1145/1.2' }).unknown, true);
  assert.equal(classifyVenue({ name: '' }, { doi: '10.1145/1.2', arxivId: '2401.00001' }).abbr, 'arXiv');
});
test('학회 분류: 이름이 비슷한 다른 학회·워크숍을 본 학회로 줄이지 않는다', () => {
  for (const name of ['International Conference on Machine Learning and Applications', 'International Conference on Machine Learning, Neural Networks and Computer Software', 'International Conference on Computational Linguistics and Natural Language Processing (CLNLP)', 'SIGIR Forum', 'SIGIR-AP',
    'SURE@RecSys', 'AI4SC@AAAI', 'VLDB Workshops', 'AAAI Fall Symposia', 'Information Processing & Management']) assert.ok(!['ICML', 'COLING', 'SIGIR', 'RecSys', 'AAAI', 'VLDB'].includes(classifyVenue({ name, type: 'conference' }).abbr), name);
  assert.equal(classifyVenue({ name: 'SURE@RecSys' }).workshop, true); assert.equal(classifyVenue({ name: 'International Workshop on the Semantic Web' }).workshop, undefined);
  assert.equal(classifyVenue({ name: 'Findings of the Association for Computational Linguistics: EMNLP 2024' }).abbr, 'Findings of ACL');
  assert.equal(classifyVenue({ name: 'Language Resources and Evaluation', type: 'journal' }).abbr, 'Language Resources and Evaluation');
  assert.equal(classifyVenue({ name: 'Emerging Tech &amp;amp; Innovation' }).name, 'Emerging Tech & Innovation');
});
test('학회 분류: 실제 이름 → 약칭', () => {
  for (const [name, abbr] of Object.entries({ 'Computer Vision and Pattern Recognition': 'CVPR', 'Trans. Mach. Learn. Res.': 'TMLR', 'Second Annual Conference on Language Modeling (COLM 2025)': 'COLM', 'IEEE International Conference on Computer Vision': 'ICCV', 'European Conference on Computer Vision': 'ECCV',
    'IEEE International Conference on Acoustics, Speech, and Signal Processing': 'ICASSP', 'European Conference on Information Retrieval': 'ECIR', 'International Joint Conference on Artificial Intelligence': 'IJCAI', 'ACM Conference on Recommender Systems': 'RecSys', 'International Conference on Human Factors in Computing Systems': 'CHI',
    'Conference on Fairness, Accountability and Transparency': 'FAccT', 'International Conference on Machine Learning': 'ICML', 'Neural Information Processing Systems': 'NeurIPS', 'Annual Meeting of the Association for Computational Linguistics': 'ACL', 'Knowledge Discovery and Data Mining': 'KDD', 'The Web Conference': 'WWW',
    'International Conference on Language Resources and Evaluation': 'LREC', 'Annual International ACM SIGIR Conference on Research and Development in Information Retrieval': 'SIGIR' })) assert.equal(classifyVenue({ name }).abbr, abbr, name);
});

test('Crossref 는 한 번에 하나씩 부르고, 연결 실패는 한 번 다시 시도한다', async (t) => {
  let now = 0, max = 0; const tried = {};
  t.mock.method(globalThis, 'fetch', async (u) => {
    if (u.includes('openalex')) return { ok: false, status: 404 };
    max = Math.max(max, ++now); await new Promise((r) => setTimeout(r, 3)); now--;
    if (u.includes('flaky') && !(tried[u] = (tried[u] || 0) + 1, tried[u] > 1)) throw new TypeError('fetch failed');
    return { ok: true, status: 200, json: async () => ({ message: { author: [{ affiliation: [{ name: 'Bosch' }] }] } }) };
  });
  const find = createDoiLookup({ gap: 0, backoff: 1 });
  assert.deepEqual(await Promise.all(['10.1/a', '10.1/flaky', '10.1/b', '10.1/c'].map(find)), Array(4).fill('Bosch')); assert.equal(max, 1);
});
test('Crossref 에 연결할 수 없으면 몇 번만 시도하고 나머지는 "미확인"으로 바로 끝낸다', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (u) => { if (u.includes('openalex')) return { ok: false, status: 404 }; calls++; await new Promise((r) => setTimeout(r, 12)); throw new TypeError('fetch failed'); });
  const ids = Array.from({ length: 30 }, (_, i) => `10.1/${i}`), all = (o) => Promise.all(ids.map(createDoiLookup({ gap: 0, backoff: 1, ...o })));
  assert.deepEqual(await all({ slow: 5 }), Array(30).fill(undefined)); assert.equal(calls, 1); // 오래 기다리다 실패
  calls = 0; assert.deepEqual(await all({}), Array(30).fill(undefined)); assert.equal(calls, 4); // 바로 끊김: 2건 × 2회
});
