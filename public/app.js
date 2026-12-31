const $ = (id) => document.getElementById(id);
const { liveUpdater, esc, venueLabel, usageCell, reviewCell, setReview, claimText, matches, csv } = window.RESULTS_UI;
const { t, pick } = I18N;
// 서버 오류는 {ko,en} 객체일 수 있다 → 표시 시점의 언어로 변환
const apiError = (m, fallback) => Object.assign(new Error(typeof m === 'string' ? m : pick(m) || fallback), { i18n: typeof m === 'object' ? m : null });
const errText = (e) => (e.i18n ? pick(e.i18n) : e.message);
const api = async (url, opt) => {
  const r = await fetch(url, opt && { ...opt, headers: { 'Content-Type': 'application/json' }, body: opt.body && JSON.stringify(opt.body) });
  const j = await r.json();
  if (!r.ok) throw apiError(j.error, r.statusText);
  return j;
};
let statusFn = () => '', lastLogs = [], lastRes = null;
const setStatus = (fn) => { statusFn = fn; $('status').textContent = fn(); };

let page = 1, query = '', jobUrl = null;
let companies = [], selected = new Set(), editing = null, results = [], dataset = {};

async function init() {
  const cfg = await api('/api/config');
  dataset = cfg.dataset;
  // 기본값: 올해 - 3년 (브라우저 시계 기준으로 자동 계산)
  $('fromYear').value = new Date().getFullYear() - 3;
  $('dsName').value = dataset.name; $('dsUrl').value = dataset.url;
  companies = await api('/api/companies');
  selected = new Set(companies.map((c) => c.name));
  renderCompanies();
}

function renderCompanies() {
  $('compCount').textContent = `(${selected.size}/${companies.length})`;
  $('companies').innerHTML = companies.map((c) => `<span class="chip" title="${esc(c.aliases.join(', '))}">
    <label class="inline"><input type="checkbox" data-n="${esc(c.name)}" ${selected.has(c.name) ? 'checked' : ''}> ${esc(c.name)}</label>
    <button data-edit="${esc(c.name)}" title="${esc(t('edit'))}">✎</button><button data-del="${esc(c.name)}" title="${esc(t('del'))}">✕</button></span>`).join('');
}

$('companies').addEventListener('click', async (e) => {
  const el = e.target;
  try {
    if (el.dataset.del) {
      if (!confirm(t('confirmDel', { name: el.dataset.del }))) return;
      companies = await api('/api/companies/' + encodeURIComponent(el.dataset.del), { method: 'DELETE' });
      selected.delete(el.dataset.del);
    } else if (el.dataset.edit) {
      const c = companies.find((x) => x.name === el.dataset.edit);
      editing = c.name; $('cName').value = c.name; $('cAliases').value = c.aliases.join(', ');
      $('cSave').textContent = t('edit'); $('cCancel').hidden = false; return;
    } else if (el.dataset.n) {
      el.checked ? selected.add(el.dataset.n) : selected.delete(el.dataset.n);
    }
    renderCompanies();
  } catch (err) { alert(errText(err)); }
});
const resetForm = () => { editing = null; $('compForm').reset(); $('cSave').textContent = t('add'); $('cCancel').hidden = true; };
$('cCancel').onclick = resetForm;
$('compForm').onsubmit = async (e) => {
  e.preventDefault();
  const body = { name: $('cName').value.trim(), aliases: $('cAliases').value.split(',').map((s) => s.trim()).filter(Boolean) };
  try {
    if (editing) {
      companies = await api('/api/companies/' + encodeURIComponent(editing), { method: 'PUT', body });
      if (selected.delete(editing)) selected.add(body.name);
    } else {
      companies = await api('/api/companies', { method: 'POST', body });
      selected.add(body.name);
    }
    resetForm(); renderCompanies();
  } catch (err) { alert(errText(err)); }
};
$('selAll').onclick = () => { selected = new Set(companies.map((c) => c.name)); renderCompanies(); };
$('selNone').onclick = () => { selected.clear(); renderCompanies(); };

$('go').onclick = async () => {
  const missing = ['fromYear', 'dsName', 'dsUrl'].find((id) => !$(id).value.trim());
  if (missing) { $(missing).focus(); setStatus(() => t('needRequired')); return; }
  const updater = liveUpdater($('rows'), (r) => showResults(r, 'live'));
  $('go').disabled = true; $('resultCard').hidden = true; page = 1;
  $('bar').hidden = false; $('log').hidden = false; lastLogs = []; renderLog(); setStatus(() => t('running'));
  try {
    const { jobId } = await api('/api/search', { method: 'POST', body: {
      fromYear: Number($('fromYear').value), companies: [...selected],
      dataset: { name: $('dsName').value.trim(), url: $('dsUrl').value.trim(), refArxiv: $('dsRef').value.trim(), keywords: $('dsKeywords').value.trim() },
    } });
    for (;;) {
      if (!jobUrl) { jobUrl = '/api/jobs/' + jobId; $('stop').hidden = false; $('stop').disabled = false; }
      await new Promise((r) => setTimeout(r, 1200));
      const j = await api(jobUrl);
      lastLogs = j.logs; renderLog();
      $('bar').firstElementChild.style.width = `${Math.round(j.percent * 100)}%`;
      if (j.status === 'error') throw apiError(j.error, 'error');
      if (j.status === 'running') { if (j.result) updater.push(j.result); continue; }
      updater.stop();
      const cancelled = j.status === 'cancelled', any = !cancelled || j.result?.results.length;
      if (any) showResults(j.result, cancelled ? 'cancelled' : undefined); else $('resultCard').hidden = true;
      setStatus(() => t(!cancelled ? 'done' : any ? 'cancelled' : 'cancelledNone'));
      break;
    }
  } catch (err) { updater.stop(); $('resultCard').hidden = true; setStatus(() => t('errorPrefix', { msg: errText(err) })); }
  $('go').disabled = false; $('stop').hidden = true; jobUrl = null;
};
$('stop').onclick = () => { $('stop').disabled = true; if (jobUrl) api(jobUrl, { method: 'DELETE' }).catch(() => { $('stop').disabled = false; }); };
$('cacheClear').onclick = async (e) => { try { await api('/api/cache', { method: 'DELETE' }); e.target.textContent = t('cacheCleared'); setTimeout(() => (e.target.textContent = t('cacheClear')), 1500); } catch (err) { alert(errText(err)); } };

function renderLog() { $('log').textContent = lastLogs.map(pick).join('\n'); $('log').scrollTop = 1e9; }

function renderMeta() {
  const res = lastRes; if (!res) return;
  const parts = [...(res.phase ? [t(res.phase === 'live' ? 'metaLive' : 'metaCancelled')] : []), t('metaSource', { src: pick(res.source) }), t('metaScanned', { n: res.scanned }) + (res.skipped ? ' ' + t('metaSkipped', { n: res.skipped }) : ''), t('metaSince', { y: res.fromYear }), t('metaNewest')];
  if (res.reference) parts.push(t('metaRef', { title: res.reference.title + (res.reference.arxiv ? ` (arXiv:${res.reference.arxiv})` : '') }), t('metaKw', { kw: res.keywords.join(', ') }));
  $('meta').textContent = parts.join(' · ');
}
/** phase: 'live'(검색 중 중간 결과) / 'cancelled' / undefined(완료) */
function showResults(res, phase) {
  results = res.results; lastRes = { ...res, phase };
  renderMeta(); renderRows(); $('resultCard').hidden = false;
}
function renderRows() {
  const all = filtered(), size = Number($('pageSize').value) || 20;
  const pages = Math.max(1, Math.ceil(all.length / size)); page = Math.min(page, pages);
  const start = (page - 1) * size, list = all.slice(start, start + size);
  $('resCount').textContent = query || $('onlyOfficial').checked || $('fUsage').value || $('fReview').value ? t('countFiltered', { n: all.length, total: results.length }) : t('countAll', { n: all.length });
  renderPager(pages);
  $('rows').innerHTML = list.map((r, i) => {
    return `<tr><td class="no">${all.length - start - i}</td><td>${esc(venueLabel(r))}${r.venueInfo.official ? '' : `<br><span class="badge">${esc(t('notOfficial'))}</span>`}
      ${r.venueInfo.official && r.venueInfo.abbr !== r.venueInfo.name ? `<br><small>${esc(r.venueInfo.name)}</small>` : ''}</td>
      <td>${esc(r.title)} (${esc(r.year)})</td><td>${esc(r.companies.join(', '))}</td>
      <td><a href="${esc(r.url)}" target="_blank" rel="noopener" title="${esc(r.url)}">${esc(linkLabel(r.url))}</a>${mainPdf(r) ? ` · <a href="${esc(mainPdf(r))}" target="_blank" rel="noopener" title="${esc(mainPdf(r))}">PDF</a>` : ''}${r.publishedUrl && r.publishedUrl !== r.url ? `<br><a href="${esc(r.publishedUrl)}" target="_blank" rel="noopener" title="${esc(r.publishedUrl)}">${esc(t('publishedLink'))} (${esc(linkLabel(r.publishedUrl))})</a>${r.publishedPdf ? ` · <a href="${esc(r.publishedPdf)}" target="_blank" rel="noopener" title="${esc(r.publishedPdf)}">PDF</a>` : ''}` : ''}</td>
      <td>${esc(r.dataset)}</td><td>${usageCell(r)}</td><td>${reviewCell(r, results.indexOf(r))}</td><td><button data-copy="${results.indexOf(r)}">${esc(t('copy'))}</button></td></tr>`;
  }).join('') || `<tr><td colspan="9">${esc(t('none'))}</td></tr>`;
}

// 표에는 짧은 이름만 보여주고(링크·복사 텍스트는 전체 URL 유지), 전체 주소는 마우스를 올리면 title 로 표시
// arXiv 논문이면 PDF 바로 받기 링크를 만든다 (arXiv 가 아닌 논문은 null)
const pdfUrl = (r) => {
  const id = r.arxivId || (String(r.url).match(/arxiv\.org\/abs\/([\w.\/-]+)/i) || [])[1];
  return id ? `https://arxiv.org/pdf/${id}` : null;
};
// 메인 줄 PDF: arXiv PDF, 없으면(출판본만 있는 논문) 출판본 PDF
const mainPdf = (r) => pdfUrl(r) || (r.publishedUrl === r.url ? r.publishedPdf : null);
function linkLabel(url = '') {
  const ax = url.match(/arxiv\.org\/(?:abs|pdf|html)\/([\w.\-\/]+?)(?:v\d+)?(?:\.pdf)?$/i);
  if (ax) return `arXiv:${ax[1]}`;
  const doi = url.match(/doi\.org\/(.+)$/i);
  if (doi) return `DOI:${doi[1].length > 28 ? doi[1].slice(0, 27) + '…' : doi[1]}`;
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}
function filtered() {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  return results.filter((r) => {
    if ($('onlyOfficial').checked && !r.venueInfo.official) return false;
    if (!matches(r, { usage: $('fUsage').value, review: $('fReview').value })) return false;
    if (!terms.length) return true;
    const hay = [r.title, r.year, r.companies.join(' '), r.venueInfo.abbr, r.venueInfo.name, r.url, r.dataset, ...(r.evidence?.snippets || [])].join(' ').toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}
function renderPager(pages) {
  const btn = (label, p, { cur, dis } = {}) => `<button data-page="${p}" ${cur ? 'class="cur"' : ''} ${dis ? 'disabled' : ''}>${label}</button>`;
  const from = Math.max(1, Math.min(page - 2, pages - 4)), to = Math.min(pages, from + 4);
  let h = btn('«', 1, { dis: page === 1 }) + btn('‹', page - 1, { dis: page === 1 });
  for (let p = from; p <= to; p++) h += btn(p, p, { cur: p === page });
  h += btn('›', page + 1, { dis: page === pages }) + btn('»', pages, { dis: page === pages });
  $('pager').innerHTML = pages > 1 ? h + `<span class="sub">&nbsp;${esc(t('pageOf', { p: page, n: pages }))}</span>` : '';
}
$('pager').addEventListener('click', (e) => { const p = Number(e.target.dataset.page); if (p) { page = p; renderRows(); $('rows').closest('.scroll').scrollIntoView({ block: 'start' }); } });
$('pageSize').onchange = () => { page = 1; renderRows(); };
let qTimer; $('q').oninput = (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { query = e.target.value.trim(); page = 1; renderRows(); }, 200); };
$('qClear').onclick = () => { $('q').value = ''; query = ''; page = 1; renderRows(); };
for (const id of ['onlyOfficial', 'fUsage', 'fReview']) $(id).onchange = () => { page = 1; renderRows(); };
$('rows').addEventListener('change', (e) => {
  const { review, note } = e.target.dataset;
  if (review != null) setReview(results[review], { status: e.target.value });
  else if (note != null) setReview(results[note], { note: e.target.value.trim() });
  if (review != null && $('fReview').value) renderRows(); // 검토 상태로 거르는 중이면 목록 갱신
});
$('rows').addEventListener('click', async (e) => {
  const i = e.target.dataset.copy; if (i == null) return;
  await navigator.clipboard.writeText(claimText(results[i])); e.target.textContent = t('copied');
  setTimeout(() => (e.target.textContent = t('copy')), 1500);
});
$('csv').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv(results)], { type: 'text/csv' }));
  a.download = 'papers.csv'; a.click();
};
I18N.onChange(() => {
  renderCompanies(); $('cSave').textContent = editing ? t('edit') : t('add');
  $('status').textContent = statusFn(); renderLog(); renderMeta();
  if (results.length || !$('resultCard').hidden) renderRows();
});
init().catch((e) => setStatus(() => t('initError', { msg: errText(e) })));
