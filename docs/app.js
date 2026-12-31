import { normalize, search, dedupe, classifyVenue } from './lib.js';
import { createCache, idbStore } from './cache.js';
import { EVIDENCE_VERSION } from './evidence.js';
import { createView } from './results-view.js';
import { createConditions } from './conditions.js';

const $ = (id) => document.getElementById(id);
const { t, pick } = window.I18N, { esc } = window.RESULTS_UI;
const errText = (e) => (e.i18n ? pick(e.i18n) : e.message);
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const paperCache = createCache(idbStore());
const view = createView();
let stopCtl = null, conditions = null;
let companies = [], selected = new Set(), editing = null;

async function defaults() { return normalize(await (await fetch('data/major-company-list.json')).json()); }
function persist() { store.set('companies', JSON.stringify(companies)); }
async function init() {
  $('fromYear').value = new Date().getFullYear() - 3;
  $('apiKey').value = store.get('apiKey') || '';
  try { companies = normalize(JSON.parse(store.get('companies'))); } catch { companies = await defaults(); }
  selected = new Set(companies.map((c) => c.name));
  conditions = createConditions({ all: () => companies.map((c) => c.name), selected: () => selected, select: (names) => { selected = new Set(names); render(); } });
  const { from, missing } = conditions.restore();
  render();
  if (from === 'link') view.status(() => t('linkLoaded') + (missing.length ? ` ${t('linkMissing', { names: missing.join(', ') })}` : ''));
  await dropOldResults();
  const hit = await paperCache.get(lastKey()); // 같은 조건으로 마지막에 성공한 결과를 바로 보여준다
  if (hit && !stopCtl) { view.show(hit, 'saved', hit.savedAt); if (from !== 'link') view.status(() => t('savedLoaded', { date: new Date(hit.savedAt).toLocaleString() })); }
}
// 마지막으로 성공한 결과를 조건별로 저장한다. 활용 판정 규칙이 바뀌면(EVIDENCE_VERSION) 예전 결과는 쓰지 않는다.
const lastKey = () => `last${EVIDENCE_VERSION}:${conditions.id()}`;
/** 예전 버전은 결과를 localStorage 에 저장해 용량을 채울 수 있었다(검토 내용 저장 실패의 원인). 지금은 IndexedDB 를 쓰므로 지운다. */
async function dropOldResults() { try { for (const k of Object.keys(localStorage)) if (k.startsWith('cache:')) localStorage.removeItem(k); } catch { /* 저장소 사용 불가 */ } }
function render() {
  $('compCount').textContent = `(${selected.size}/${companies.length})`;
  $('companies').innerHTML = companies.map((c) => `<span class="chip" title="${esc(c.aliases.join(', '))}"><label class="inline"><input type="checkbox" data-n="${esc(c.name)}" ${selected.has(c.name) ? 'checked' : ''}> ${esc(c.name)}</label><button data-edit="${esc(c.name)}" title="${esc(t('edit'))}">✎</button><button data-del="${esc(c.name)}" title="${esc(t('del'))}">✕</button></span>`).join('');
}
$('companies').addEventListener('click', (e) => {
  const el = e.target;
  if (el.dataset.del) { if (!confirm(t('confirmDel', { name: el.dataset.del }))) return; companies = companies.filter((c) => c.name !== el.dataset.del); selected.delete(el.dataset.del); persist(); }
  else if (el.dataset.edit) { const c = companies.find((x) => x.name === el.dataset.edit); editing = c.name; $('cName').value = c.name; $('cAliases').value = c.aliases.join(', '); $('cSave').textContent = t('edit'); $('cCancel').hidden = false; return; }
  else if (el.dataset.n) el.checked ? selected.add(el.dataset.n) : selected.delete(el.dataset.n);
  render();
});
const resetForm = () => { editing = null; $('compForm').reset(); $('cSave').textContent = t('add'); $('cCancel').hidden = true; };
$('cCancel').onclick = resetForm;
$('compForm').onsubmit = (e) => {
  e.preventDefault();
  const c = { name: $('cName').value.trim(), aliases: $('cAliases').value.split(',').map((s) => s.trim()).filter(Boolean) };
  try {
    companies = normalize(editing ? companies.map((x) => (x.name === editing ? c : x)) : [...companies, c]);
    if (editing && selected.delete(editing)) selected.add(c.name); else if (!editing) selected.add(c.name);
    persist(); resetForm(); render();
  } catch (err) { alert(errText(err)); }
};
$('selAll').onclick = () => { selected = new Set(companies.map((c) => c.name)); render(); };
$('selNone').onclick = () => { selected.clear(); render(); };
$('reset').onclick = async () => { companies = await defaults(); selected = new Set(companies.map((c) => c.name)); persist(); render(); };
$('exp').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(companies, null, 2) + '\n'], { type: 'application/json' })); a.download = 'major-company-list.json'; a.click(); };
$('imp').onclick = () => $('impFile').click();
$('impFile').onchange = async (e) => { try { companies = normalize(JSON.parse(await e.target.files[0].text())); selected = new Set(companies.map((c) => c.name)); persist(); render(); } catch (err) { alert(t('importFail', { msg: errText(err) })); } };

$('go').onclick = async () => {
  const missing = ['fromYear', 'dsName', 'dsUrl'].find((id) => !$(id).value.trim());
  if (missing) { $(missing).focus(); view.status(() => t('needRequired')); return; }
  const key = $('apiKey').value.trim(); store.set('apiKey', key); conditions.save();
  const saveAs = lastKey(), logs = []; // 검색 중에 입력란을 바꿔도 시작할 때의 조건으로 저장한다
  const fromYear = Number($('fromYear').value), withVenue = (r) => ({ ...r, fromYear, results: dedupe(r.results.map((x) => ({ ...x, venueInfo: classifyVenue(x.venue) }))) });
  stopCtl = new AbortController(); view.begin(); view.canStop();
  try {
    if (!selected.size) throw new Error(t('needCompany'));
    const dataset = { name: $('dsName').value.trim(), url: $('dsUrl').value.trim(), refArxiv: $('dsRef').value.trim() };
    const r = withVenue(await search({ fromYear, companies: companies.filter((c) => selected.has(c.name)), dataset, apiKey: key, log: (m) => { logs.push(m); view.setLogs(logs); }, progress: view.progress, partial: (x) => view.push(withVenue(x)), signal: stopCtl.signal, cache: paperCache }));
    if (r.cancelled) {
      if (r.results.length) view.show(r, 'cancelled'); else view.hide();
      view.status(() => t(r.results.length ? 'cancelled' : 'cancelledNone'));
    } else {
      view.show(r); view.status(() => t('done'));
      await paperCache.set(saveAs, { ...r, savedAt: Date.now() });
    }
  } catch (err) {
    view.hide();
    // 대체 경로까지 모두 실패한 경우: 같은 조건으로 마지막에 성공한 결과가 있으면 그것을 보여준다
    const hit = stopCtl.signal.aborted ? null : await paperCache.get(saveAs);
    if (stopCtl.signal.aborted) view.status(() => t('cancelledNone'));
    else if (hit) { view.show(hit, 'saved', hit.savedAt); view.status(() => t('searchFailedCached', { date: new Date(hit.savedAt).toLocaleString(), msg: errText(err) })); }
    else { view.status(() => t('errorPrefix', { msg: errText(err) })); if (err.budget) $('apiKey').focus(); }
  } finally { view.end(); }
};
$('stop').onclick = () => { $('stop').disabled = true; stopCtl?.abort(); };
$('cacheClear').onclick = async (e) => { await paperCache.clear().catch(() => {}); view.flash(e.target, 'cacheCleared', 'cacheClear'); };
$('share').onclick = async (e) => { if (await view.copy(conditions.link())) view.flash(e.target, 'copied', 'share'); };
$('condReset').onclick = () => { conditions.reset(); history.replaceState(null, '', location.pathname); view.status(() => ''); };
window.I18N.onChange(() => { render(); $('cSave').textContent = editing ? t('edit') : t('add'); });
init().catch((e) => view.status(() => t('initError', { msg: errText(e) })));
