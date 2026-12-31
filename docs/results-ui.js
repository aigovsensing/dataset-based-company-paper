// 검색 결과 표의 공용 로직(활용 판정 표시, 검토 상태, 복사 문구, CSV). public/ 과 docs/ 가 같은 파일을 쓴다 (npm run sync).
(function (root) {
  const { t } = root.I18N;
  const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---- 검토 상태: 데이터셋 + 논문별로 이 브라우저에 저장 { status, note, at(저장 시각) } ----
  const KEY = 'reviews';
  const read = () => { try { const v = JSON.parse(root.localStorage.getItem(KEY)); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return null; /* 저장소 사용 불가 */ } };
  let reviews = read() || {}, unsaved = false;
  /** 다른 탭이 저장한 내용을 반영한다. 저장에 실패해 메모리에만 있는 내용은 잃지 않는다. */
  function reloadReviews() { const v = read(); if (v) reviews = unsaved ? { ...v, ...reviews } : v; return !!v; }
  /** 저장 여부를 돌려준다 (용량 초과·저장소 차단이면 false) */
  function writeReviews() { try { root.localStorage.setItem(KEY, JSON.stringify(reviews)); unsaved = false; } catch { unsaved = true; } return !unsaved; }
  const paperId = (r) => (r.arxivId ? `arxiv:${r.arxivId}` : r.doi ? `doi:${r.doi.toLowerCase()}` : `title:${String(r.title).toLowerCase()}`);
  const keyOf = (r) => `${r.dataset}|${paperId(r)}`;
  const getReview = (r) => reviews[keyOf(r)] || { status: '', note: '' };
  function setReview(r, patch) {
    reloadReviews();
    const v = { ...getReview(r), ...patch, at: Date.now() };
    if (v.status || v.note) reviews[keyOf(r)] = v; else delete reviews[keyOf(r)];
    return writeReviews();
  }
  const reviewCount = () => { reloadReviews(); return Object.keys(reviews).length; };
  const exportReviews = () => { reloadReviews(); return JSON.stringify({ type: 'paper-reviews', version: 1, exportedAt: new Date().toISOString(), reviews }, null, 2) + '\n'; };
  /** 내보낸 파일을 합친다. 같은 논문이 양쪽에 있으면 나중에 저장한 쪽을 남긴다. */
  function importReviews(text) {
    let f; try { f = JSON.parse(text); } catch { /* 아래에서 처리 */ }
    if (f?.type !== 'paper-reviews' || !f.reviews || typeof f.reviews !== 'object') throw new Error(t('revBadFile'));
    reloadReviews();
    let added = 0, updated = 0, kept = 0;
    for (const [k, v] of Object.entries(f.reviews)) {
      if (!/\|(arxiv|doi|title):/.test(k) || !v || !['', 'ok', 'no'].includes(v.status ?? '')) continue;
      const cur = reviews[k], next = { status: v.status || '', note: String(v.note ?? '').slice(0, 2000), at: Number(v.at) || 0 };
      if (!next.status && !next.note) continue;
      if (cur && (cur.at || 0) >= next.at) { kept++; continue; }
      if (cur) updated++; else added++;
      reviews[k] = next;
    }
    return { added, updated, kept, saved: writeReviews() };
  }

  // ---- 활용 판정: used(활용 문구 후보) / mentioned(언급만) / none(본문에 없음) / unknown(본문 확인 불가) ----
  const usageLevel = (r) => (!r.evidence ? (r.pending ? 'pending' : 'unknown') : r.evidence.level || (r.evidence.snippets?.length ? 'mentioned' : 'none'));
  const usageLabel = (r) => t({ used: 'usageUsed', mentioned: 'usageMentioned', none: 'usageNone', unknown: 'usageUnknown', pending: 'usagePending' }[usageLevel(r)]);
  function usageCell(r) {
    const lv = usageLevel(r), ev = r.evidence;
    const head = `<span class="badge${lv === 'used' ? ' ok' : ''}">${esc(usageLabel(r))}</span>`;
    if (!ev?.snippets?.length) return head;
    return `${head}<br><small>${esc(t('usageFound', { co: r.companies.join(', '), n: ev.mentions }))}</small><blockquote>“${esc(ev.snippets.join(' … '))}”</blockquote>`;
  }
  function reviewCell(r, i) {
    const v = getReview(r);
    const opt = (val, k) => `<option value="${val}"${v.status === val ? ' selected' : ''}>${esc(t(k))}</option>`;
    return `<select data-review="${i}" aria-label="${esc(t('thReview'))}">${opt('', 'reviewNone')}${opt('ok', 'reviewOk')}${opt('no', 'reviewNo')}</select>
      <input data-note="${i}" class="note" value="${esc(v.note)}" placeholder="${esc(t('notePh'))}" aria-label="${esc(t('notePh'))}">`;
  }

  // 활용 사실은 사람이 확인했거나 활용 문구가 추출된 경우에만 적는다. 단순 언급·인용은 확인 후 기재하도록 비워 둔다.
  function claimUsage(r) {
    const co = r.companies.join(', '), used = usageLevel(r) === 'used', ok = getReview(r).status === 'ok';
    if (!used && !ok) return t('claimUsageDocs', { ds: r.dataset });
    return t('claimUsageText', { co, ds: r.dataset })
      + (used ? `\n    ${t('claimQuote', { q: r.evidence.snippets[0] })}` : '')
      + (ok ? '' : `\n    ${t('claimAuto')}`);
  }
  const venueLabel = (r) => `${r.venueInfo.abbr} (${r.year})`;
  const claimText = (r) => [
    `* ${t('claimVenue')}: ${venueLabel(r)}`, `   * ${t('claimNote')}`, `* ${t('claimTitle')}: ${r.title} (${r.year})`,
    `* ${t('claimCompany')}: ${r.companies.join(', ')}`, `* ${t('claimLink')}: ${r.url}`, `* ${t('claimDataset')}: ${r.dataset}`,
    `* ${t('claimUsage')}: ${claimUsage(r)}`,
  ].join('\n');

  // ---- 거르기·정렬 ----
  /** usage = '' | 활용 판정, review = '' | 'todo' | 'ok' | 'no', query = 공백으로 구분한 낱말을 모두 포함 */
  function matches(r, { usage, review, official, query } = {}) {
    if (official && !r.venueInfo.official) return false;
    if (usage && usageLevel(r) !== usage) return false;
    const v = getReview(r);
    if (review && (v.status || 'todo') !== review) return false;
    const terms = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return true;
    const hay = [r.title, r.year, r.companies.join(' '), r.venueInfo.abbr, r.venueInfo.name, r.url, r.dataset, v.note, ...(r.evidence?.snippets || [])].join(' ').toLowerCase();
    return terms.every((x) => hay.includes(x));
  }
  const RANK = { used: 0, mentioned: 1, pending: 2, unknown: 3, none: 4 };
  /** 기본은 받은 순서(최신순). 다른 기준에서도 같은 값끼리는 최신순을 유지한다. */
  function sortResults(list, by) {
    const cmp = {
      usage: (a, b) => RANK[usageLevel(a)] - RANK[usageLevel(b)],
      company: (a, b) => a.companies.join(', ').localeCompare(b.companies.join(', ')),
      venue: (a, b) => (b.venueInfo.official ? 1 : 0) - (a.venueInfo.official ? 1 : 0) || String(a.venueInfo.abbr).localeCompare(String(b.venueInfo.abbr)),
    }[by];
    return cmp ? [...list].sort(cmp) : list;
  }
  const counts = (list) => list.reduce((c, r) => { const s = getReview(r).status; if (usageLevel(r) === 'used') c.used++; if (s === 'ok') c.ok++; if (!s) c.todo++; return c; }, { used: 0, ok: 0, todo: 0 });

  // ---- 링크 ----
  const webUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : ''); // 외부 API 가 준 주소이므로 http(s) 만 링크로 만든다
  // arXiv 논문이면 arXiv PDF, 출판본만 있는 논문이면 출판본 PDF
  function mainPdf(r) {
    const id = r.arxivId || (String(r.url).match(/arxiv\.org\/abs\/([\w.\/-]+)/i) || [])[1];
    return id ? `https://arxiv.org/pdf/${id}` : r.publishedUrl === r.url ? r.publishedPdf : null;
  }
  // 표에는 짧은 이름만 보여주고, 전체 주소는 마우스를 올리면 title 로 표시한다 (복사 문구는 전체 주소)
  function linkLabel(url = '') {
    const ax = url.match(/arxiv\.org\/(?:abs|pdf|html)\/([\w.\-\/]+?)(?:v\d+)?(?:\.pdf)?$/i);
    if (ax) return `arXiv:${ax[1]}`;
    const doi = url.match(/doi\.org\/(.+)$/i);
    if (doi) return `DOI:${doi[1].length > 28 ? doi[1].slice(0, 27) + '…' : doi[1]}`;
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
  }

  // ---- 내려받기 ----
  function csv(results) {
    // = + - @ 로 시작하는 값은 엑셀이 수식으로 실행하므로 앞에 ' 를 붙인다
    const q = (s) => `"${String(s ?? '').replace(/^(?=[=+\-@\t\r])/, "'").replace(/"/g, '""')}"`;
    const st = { '': 'reviewNone', ok: 'reviewOk', no: 'reviewNo' };
    const rows = [['venue', 'year', 'title', 'companies', 'url', 'dataset', 'usage', 'evidence', 'review', 'note'],
      ...results.map((r) => { const v = getReview(r); return [venueLabel(r), r.year, r.title, r.companies.join('; '), r.url, r.dataset, usageLabel(r), r.evidence?.snippets?.[0] || '', t(st[v.status || '']), v.note]; })];
    return '\ufeff' + rows.map((r) => r.map(q).join(',')).join('\n');
  }
  /** 직접 "활용 확인됨"으로 표시한 논문만 모은 제출 자료(HTML). 없으면 ''. 메모는 개인 기록이므로 넣지 않는다. */
  function submission(results, { date, fromYear, reference } = {}) {
    const list = sortResults(results.filter((r) => getReview(r).status === 'ok'), 'venue');
    if (!list.length) return '';
    const link = (u) => (webUrl(u) ? `<a href="${esc(u)}">${esc(u)}</a>` : esc(u));
    const row = (k, v) => `<tr><th>${esc(t(k))}</th><td>${v}</td></tr>`;
    const official = list.filter((r) => r.venueInfo.official).length;
    return `<!doctype html>
<html lang="${esc(root.I18N.lang)}"><head><meta charset="utf-8"><title>${esc(t('docTitle', { ds: list[0].dataset }))}</title>
<style>body{font:14px/1.6 system-ui,"Noto Sans KR",sans-serif;max-width:900px;margin:24px auto;padding:0 16px;color:#1c2330}h1{font-size:20px}h2{font-size:16px;margin:24px 0 6px}table{border-collapse:collapse;width:100%;page-break-inside:avoid}th,td{border:1px solid #cbd2dd;padding:6px 10px;text-align:left;vertical-align:top}th{width:150px;background:#f1f4f9}a{word-break:break-all}.warn{color:#b45309}</style></head><body>
<h1>${esc(t('docTitle', { ds: list[0].dataset }))}</h1>
<p>${esc(t('docSummary', { date, n: list.length, official, y: fromYear }))}${reference?.arxiv ? `<br>${esc(t('metaRef', { title: `${reference.title} (arXiv:${reference.arxiv})` }))}` : ''}</p>
${list.map((r, i) => `<h2>${i + 1}. ${esc(r.title)} (${esc(r.year)})</h2>
<table>${row('claimVenue', esc(venueLabel(r)) + (r.venueInfo.official ? (r.venueInfo.name !== r.venueInfo.abbr ? ` — ${esc(r.venueInfo.name)}` : '') + (r.venueInfo.workshop ? `<br><span class="warn">${esc(t('workshop'))}</span>` : '') : `<br><span class="warn">${esc(t('claimNote'))}</span>`))}${row('claimCompany', esc(r.companies.join(', ')))}${row('claimLink', link(r.url) + (r.publishedUrl && r.publishedUrl !== r.url ? `<br>${esc(t('publishedLink'))}: ${link(r.publishedUrl)}` : ''))}${row('claimDataset', esc(r.dataset))}${row('claimUsage', esc(claimUsage(r)).replace(/\n\s*/g, '<br>'))}</table>`).join('\n')}
</body></html>
`;
  }

  // 표에서 검토 상태·메모를 입력하는 중인지 (중간 결과로 표를 다시 그리면 입력이 사라지므로 미룬다)
  const editingIn = (el) => { const a = root.document.activeElement; return !!a && el.contains(a) && a.matches('input,select'); };
  /** 중간 결과를 너무 자주 그리지 않도록 모아서 show(최신 결과) 를 부른다. 입력 중이면 끝날 때까지 미룬다. */
  function liveUpdater(rowsEl, show, wait = 800) {
    let latest = null, timer = null;
    const tick = () => { timer = null; if (editingIn(rowsEl)) timer = setTimeout(tick, wait); else show(latest); };
    return {
      push(r) { latest = r; timer ??= setTimeout(tick, wait); },
      /** 최종 결과를 그리기 직전에 호출: 남은 예약을 지우고, 입력 중이던 값은 저장(change)시킨다 */
      stop() { clearTimeout(timer); timer = null; if (editingIn(rowsEl)) root.document.activeElement.blur(); },
    };
  }

  root.RESULTS_UI = { REVIEW_KEY: KEY, liveUpdater, editingIn, esc, venueLabel, usageLevel, usageCell, reviewCell, getReview, setReview, reloadReviews, reviewCount, exportReviews, importReviews, claimText, matches, sortResults, counts, webUrl, mainPdf, linkLabel, csv, submission };
})(window);
