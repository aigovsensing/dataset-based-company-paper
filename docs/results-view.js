// 검색 진행 표시와 결과 표(거르기·정렬·페이지·검토·내려받기). public/ 과 docs/ 가 같은 파일을 쓴다 (npm run sync).
export function createView() {
  const $ = (id) => document.getElementById(id);
  const { t, pick } = window.I18N, UI = window.RESULTS_UI, { esc } = UI;
  let results = [], last = null, page = 1, query = '', logs = [], statusFn = () => '';

  // ---- 알림 ----
  const toastEl = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'toast', hidden: true }));
  toastEl.setAttribute('role', 'status');
  let toastTimer;
  const toast = (msg) => { toastEl.textContent = msg; toastEl.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.hidden = true; }, 5000); };
  const status = (fn) => { statusFn = fn; $('status').textContent = fn(); };
  /** 버튼 글자를 잠깐 바꿨다가 되돌린다 */
  const flash = (el, doneKey, key) => { el.textContent = t(doneKey); setTimeout(() => (el.textContent = t(key)), 1500); };

  // ---- 진행 표시 ----
  const renderLog = () => { $('log').textContent = logs.map(pick).join('\n'); $('log').scrollTop = 1e9; };
  const setLogs = (l) => { logs = l; renderLog(); };
  const progress = (p) => { $('bar').firstElementChild.style.width = `${Math.round(p * 100)}%`; };
  const updater = UI.liveUpdater($('rows'), (r) => show(r, 'live'));
  function begin() {
    $('go').disabled = true; $('resultCard').hidden = true; page = 1; progress(0);
    $('bar').hidden = false; $('log').hidden = false; setLogs([]); status(() => t('running'));
  }
  const canStop = () => { $('stop').hidden = false; $('stop').disabled = false; };
  const end = () => { updater.stop(); $('go').disabled = false; $('stop').hidden = true; };
  const hide = () => { $('resultCard').hidden = true; };

  // ---- 결과 ----
  /** phase: 'live'(검색 중 중간 결과) / 'cancelled' / 'saved'(저장된 결과, savedAt 필요) / undefined(완료) */
  function show(r, phase, savedAt) {
    if (phase !== 'live') updater.stop();
    last = { ...r, results: null, phase, savedAt }; results = r.results;
    renderMeta(); rows(); $('resultCard').hidden = false;
  }
  function renderMeta() {
    if (!last) return;
    const r = last, phase = { live: () => t('metaLive'), cancelled: () => t('metaCancelled'), saved: () => t('metaSaved', { date: new Date(r.savedAt).toLocaleString() }) }[r.phase];
    $('meta').textContent = [...(phase ? [phase()] : []), t('metaSource', { src: pick(r.source) }), t('metaScanned', { n: r.scanned }) + (r.skipped ? ' ' + t('metaSkipped', { n: r.skipped }) : ''), t('metaSince', { y: r.fromYear }),
      ...(r.reference ? [t('metaRef', { title: r.reference.title + (r.reference.arxiv ? ` (arXiv:${r.reference.arxiv})` : '') }), t('metaKw', { kw: r.keywords.join(', ') })] : [])].join(' · ');
    $('failed').hidden = !r.failed || r.phase === 'live';
    $('failedMsg').textContent = r.failed ? t('metaFailed', { n: r.failed }) : '';
  }
  const filters = () => ({ usage: $('fUsage').value, review: $('fReview').value, official: $('onlyOfficial').checked, query });
  const filtered = () => UI.sortResults(results.filter((r) => UI.matches(r, filters())), $('fSort').value);
  const a = (url, text, cls = '') => (UI.webUrl(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener" title="${esc(url)}"${cls}>${esc(text)}</a>` : esc(text));
  function links(r) {
    const pdf = UI.mainPdf(r), other = r.publishedUrl && r.publishedUrl !== r.url;
    return a(r.url, UI.linkLabel(r.url)) + (pdf ? ` · ${a(pdf, 'PDF')}` : '')
      + (other ? `<br>${a(r.publishedUrl, `${t('publishedLink')} (${UI.linkLabel(r.publishedUrl)})`)}${r.publishedPdf ? ` · ${a(r.publishedPdf, 'PDF')}` : ''}` : '');
  }
  function rows() {
    const all = filtered(), size = Number($('pageSize').value) || 20, f = filters();
    const pages = Math.max(1, Math.ceil(all.length / size)); page = Math.min(page, pages);
    const start = (page - 1) * size;
    $('resCount').textContent = f.query || f.official || f.usage || f.review ? t('countFiltered', { n: all.length, total: results.length }) : t('countAll', { n: all.length });
    const c = UI.counts(results);
    $('summary').textContent = t('summary', { used: c.used, ok: c.ok, todo: c.todo });
    pager(pages);
    $('rows').innerHTML = all.slice(start, start + size).map((r, i) => {
      const n = results.indexOf(r), v = r.venueInfo;
      return `<tr><td class="no">${all.length - start - i}</td><td>${esc(UI.venueLabel(r))}${!v.official ? `<br><span class="badge">${esc(t(v.unknown ? 'venueUnknown' : 'notOfficial'))}</span>` : (v.abbr !== v.name ? `<br><small>${esc(v.name)}</small>` : '') + (v.workshop ? `<br><span class="badge">${esc(t('workshop'))}</span>` : '')}</td>
      <td>${esc(r.title)} (${esc(r.year)})</td><td>${esc(r.companies.join(', '))}</td><td>${links(r)}</td>
      <td>${esc(r.dataset)}</td><td>${UI.usageCell(r)}</td><td>${UI.reviewCell(r, n)}</td><td><button data-copy="${n}">${esc(t('copy'))}</button></td></tr>`;
    }).join('') || `<tr><td colspan="9">${esc(t('none'))}</td></tr>`;
  }
  function pager(pages) {
    const btn = (label, p, { cur, dis } = {}) => `<button data-page="${p}" ${cur ? 'class="cur" aria-current="page"' : ''} ${dis ? 'disabled' : ''}>${label}</button>`;
    const from = Math.max(1, Math.min(page - 2, pages - 4)), to = Math.min(pages, from + 4);
    let h = btn('«', 1, { dis: page === 1 }) + btn('‹', page - 1, { dis: page === 1 });
    for (let p = from; p <= to; p++) h += btn(p, p, { cur: p === page });
    h += btn('›', page + 1, { dis: page === pages }) + btn('»', pages, { dis: page === pages });
    $('pager').innerHTML = pages > 1 ? h + `<span class="sub">&nbsp;${esc(t('pageOf', { p: page, n: pages }))}</span>` : '';
  }
  const first = () => { page = 1; rows(); };
  $('pager').addEventListener('click', (e) => { const p = Number(e.target.dataset.page); if (p) { page = p; rows(); $('rows').closest('.scroll').scrollIntoView({ block: 'start' }); } });
  for (const id of ['pageSize', 'onlyOfficial', 'fUsage', 'fReview', 'fSort']) $(id).onchange = first;
  let qTimer; $('q').oninput = (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { query = e.target.value.trim(); first(); }, 200); };
  $('qClear').onclick = () => { clearTimeout(qTimer); $('q').value = ''; query = ''; first(); };

  // ---- 검토 ----
  $('rows').addEventListener('change', (e) => {
    const { review, note } = e.target.dataset;
    if (review == null && note == null) return;
    const saved = review != null ? UI.setReview(results[review], { status: e.target.value }) : UI.setReview(results[note], { note: e.target.value.trim() });
    if (!saved) toast(t('reviewSaveFail'));
    if (review == null) return;
    if ($('fReview').value) rows(); // 검토 상태로 거르는 중이면 목록 갱신
    else { const c = UI.counts(results); $('summary').textContent = t('summary', { used: c.used, ok: c.ok, todo: c.todo }); }
  });
  // 다른 탭에서 검토한 내용을 반영한다 (입력 중이면 그대로 두고, 저장할 때 합쳐진다)
  window.addEventListener('storage', (e) => { if (e.key === UI.REVIEW_KEY && UI.reloadReviews() && results.length && !UI.editingIn($('rows'))) rows(); });

  // ---- 복사·내려받기 ----
  /** 서버 버전을 http://IP 로 열면 navigator.clipboard 가 없으므로 예전 방식으로 복사한다 */
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* 아래 방식으로 */ }
    const box = document.body.appendChild(Object.assign(document.createElement('textarea'), { value: text }));
    box.style.cssText = 'position:fixed;top:0;opacity:0'; box.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* 실패로 처리 */ }
    box.remove();
    if (!ok) toast(t('copyFail'));
    return ok;
  }
  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  $('rows').addEventListener('click', async (e) => { const i = e.target.dataset.copy; if (i != null && await copy(UI.claimText(results[i]))) flash(e.target, 'copied', 'copy'); });
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  $('csv').onclick = () => download('papers.csv', UI.csv(results), 'text/csv');
  $('doc').onclick = () => {
    const html = UI.submission(results, { ...last, date: today() });
    if (html) download(`submission-${today()}.html`, html, 'text/html'); else toast(t('docNone'));
  };
  $('revExp').onclick = () => { const n = UI.reviewCount(); if (n) download(`reviews-${today()}.json`, UI.exportReviews(), 'application/json'); else toast(t('revNone')); };
  $('revImp').onclick = () => $('revFile').click();
  $('revFile').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try { const r = UI.importReviews(await file.text()); if (results.length) rows(); toast(r.saved ? t('revImported', r) : t('reviewSaveFail')); }
    catch (err) { toast(t('importFail', { msg: err.message })); }
    e.target.value = ''; // 같은 파일을 다시 골라도 동작하게
  };
  $('retry').onclick = () => $('go').click();
  for (const id of ['fromYear', 'dsName', 'dsUrl', 'dsRef', 'dsKeywords']) $(id)?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && !$('go').disabled) $('go').click(); });

  window.I18N.onChange(() => { $('status').textContent = statusFn(); renderLog(); renderMeta(); toastEl.hidden = true; if (!$('resultCard').hidden) rows(); });
  return { begin, canStop, end, hide, show, status, setLogs, progress, push: updater.push, copy, toast, flash };
}
