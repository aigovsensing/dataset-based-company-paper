import { createCache, idbStore } from './cache.js';
import { createView } from './results-view.js';
import { createConditions } from './conditions.js';

const $ = (id) => document.getElementById(id);
const { t, pick } = window.I18N, { esc } = window.RESULTS_UI;
// 서버 오류는 {ko,en} 객체일 수 있다 → 표시 시점의 언어로 변환
const apiError = (m, fallback) => Object.assign(new Error(typeof m === 'string' ? m : pick(m) || fallback), { i18n: typeof m === 'object' ? m : null });
const errText = (e) => (e.i18n ? pick(e.i18n) : e.message);
const api = async (url, opt) => {
  const r = await fetch(url, opt && { ...opt, headers: { 'Content-Type': 'application/json' }, body: opt.body && JSON.stringify(opt.body) });
  const j = await r.json();
  if (!r.ok) throw Object.assign(apiError(j.error, r.statusText), { status: r.status });
  return j;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 진행 중인 검색을 탭에 기억해 두면 새로고침해도 이어서 볼 수 있다
const session = { get: () => { try { return JSON.parse(sessionStorage.getItem('job')); } catch { return null; } }, set: (v) => { try { v ? sessionStorage.setItem('job', JSON.stringify(v)) : sessionStorage.removeItem('job'); } catch { /* 무시 */ } } };
const resultCache = createCache(idbStore('last-results')); // 조건별로 마지막에 성공한 결과
const view = createView();
let jobUrl = null, conditions = null, rules = '';
let companies = [], selected = new Set(), editing = null;
const lastKey = () => `last${rules}:${conditions.id()}`;

async function init() {
  const cfg = await api('/api/config'); rules = cfg.rules;
  // 기본값: 올해 - 3년 (브라우저 시계 기준으로 자동 계산)
  $('fromYear').value = new Date().getFullYear() - 3;
  $('dsName').value = cfg.dataset.name; $('dsUrl').value = cfg.dataset.url;
  companies = await api('/api/companies');
  selected = new Set(companies.map((c) => c.name));
  conditions = createConditions({ all: () => companies.map((c) => c.name), selected: () => selected, select: (names) => { selected = new Set(names); renderCompanies(); } });
  const { from, missing } = conditions.restore();
  renderCompanies();
  if (from === 'link') view.status(() => t('linkLoaded') + (missing.length ? ` ${t('linkMissing', { names: missing.join(', ') })}` : ''));
  const job = session.get();
  if (job && await api(`/api/jobs/${job.id}`).then(() => true, () => false)) return follow(job.id, job.saveAs);
  const hit = await resultCache.get(lastKey());
  if (hit && !jobUrl) { view.show(hit, 'saved', hit.savedAt); if (from !== 'link') view.status(() => t('savedLoaded', { date: new Date(hit.savedAt).toLocaleString() })); }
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
  if (missing) { $(missing).focus(); view.status(() => t('needRequired')); return; }
  conditions.save(); const saveAs = lastKey(); view.begin();
  try {
    const { jobId } = await api('/api/search', { method: 'POST', body: {
      fromYear: Number($('fromYear').value), companies: [...selected],
      dataset: { name: $('dsName').value.trim(), url: $('dsUrl').value.trim(), refArxiv: $('dsRef').value.trim(), keywords: $('dsKeywords').value.trim() },
    } });
    session.set({ id: jobId, saveAs });
    await follow(jobId, saveAs);
  } catch (err) { view.hide(); view.status(() => t('errorPrefix', { msg: errText(err) })); view.end(); }
};
/** 서버에서 도는 검색을 끝날 때까지 지켜본다 */
async function follow(jobId, saveAs) {
  if (!$('go').disabled) view.begin();
  jobUrl = '/api/jobs/' + jobId; view.canStop();
  try {
    for (let lost = 0; ;) {
      await sleep(1200);
      let j;
      try { j = await api(jobUrl); if (lost) view.status(() => t('running')); lost = 0; } catch (e) {
        if (e.status === 404) throw new Error(t('jobLost'));
        if (e.status || ++lost > 20) throw e; // 연결이 잠깐 끊긴 것이면 기다렸다가 이어서 받는다
        view.status(() => t('reconnecting')); await sleep(1500); continue;
      }
      view.setLogs(j.logs); view.progress(j.percent);
      if (j.status === 'error') throw apiError(j.error, 'error');
      if (j.status === 'running') { if (j.result) view.push(j.result); continue; }
      const cancelled = j.status === 'cancelled', any = !cancelled || j.result?.results.length;
      if (any) view.show(j.result, cancelled ? 'cancelled' : undefined); else view.hide();
      view.status(() => t(!cancelled ? 'done' : any ? 'cancelled' : 'cancelledNone'));
      if (!cancelled) await resultCache.set(saveAs, { ...j.result, savedAt: Date.now() });
      break;
    }
  } catch (err) {
    view.hide();
    const hit = await resultCache.get(saveAs);
    if (hit) { view.show(hit, 'saved', hit.savedAt); view.status(() => t('searchFailedCached', { date: new Date(hit.savedAt).toLocaleString(), msg: errText(err) })); }
    else view.status(() => t('errorPrefix', { msg: errText(err) }));
  } finally { view.end(); jobUrl = null; session.set(null); }
}
$('stop').onclick = () => { $('stop').disabled = true; if (jobUrl) api(jobUrl, { method: 'DELETE' }).catch(() => { $('stop').disabled = false; }); };
$('cacheClear').onclick = async (e) => { try { await api('/api/cache', { method: 'DELETE' }); await resultCache.clear().catch(() => {}); view.flash(e.target, 'cacheCleared', 'cacheClear'); } catch (err) { alert(errText(err)); } };
$('share').onclick = async (e) => { if (await view.copy(conditions.link())) view.flash(e.target, 'copied', 'share'); };
$('condReset').onclick = () => { conditions.reset(); history.replaceState(null, '', location.pathname); view.status(() => ''); };
window.I18N.onChange(() => { renderCompanies(); $('cSave').textContent = editing ? t('edit') : t('add'); });
init().catch((e) => view.status(() => t('initError', { msg: errText(e) })));
