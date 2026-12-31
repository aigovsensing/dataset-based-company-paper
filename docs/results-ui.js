// 검색 결과 표의 공용 로직(활용 판정 표시, 검토 상태, 복사 문구, CSV). public/ 과 docs/ 가 같은 파일을 쓴다 (npm run sync).
(function (root) {
  const { t } = root.I18N;
  const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---- 검토 상태: 데이터셋 + 논문별로 이 브라우저에 저장 ----
  const KEY = 'reviews';
  let reviews = {};
  try { reviews = JSON.parse(root.localStorage.getItem(KEY)) || {}; } catch { /* 저장소 사용 불가 */ }
  const paperId = (r) => (r.arxivId ? `arxiv:${r.arxivId}` : r.doi ? `doi:${r.doi.toLowerCase()}` : `title:${String(r.title).toLowerCase()}`);
  const keyOf = (r) => `${r.dataset}|${paperId(r)}`;
  const getReview = (r) => reviews[keyOf(r)] || { status: '', note: '' };
  function setReview(r, patch) {
    const v = { ...getReview(r), ...patch };
    if (v.status || v.note) reviews[keyOf(r)] = v; else delete reviews[keyOf(r)];
    try { root.localStorage.setItem(KEY, JSON.stringify(reviews)); } catch { /* 무시 */ }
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

  // 화면 필터: usage = '' | 'used', review = '' | 'todo' | 'ok' | 'no'
  const matches = (r, { usage, review }) => (!usage || usageLevel(r) === usage) && (!review || (getReview(r).status || 'todo') === review);

  function csv(results) {
    const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const st = { '': 'reviewNone', ok: 'reviewOk', no: 'reviewNo' };
    const rows = [['venue', 'year', 'title', 'companies', 'url', 'dataset', 'usage', 'evidence', 'review', 'note'],
      ...results.map((r) => { const v = getReview(r); return [venueLabel(r), r.year, r.title, r.companies.join('; '), r.url, r.dataset, usageLabel(r), r.evidence?.snippets?.[0] || '', t(st[v.status]), v.note]; })];
    return '\ufeff' + rows.map((r) => r.map(q).join(',')).join('\n');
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

  root.RESULTS_UI = { liveUpdater, esc, venueLabel, usageLevel, usageCell, reviewCell, getReview, setReview, claimText, matches, csv };
})(window);
