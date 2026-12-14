'use strict';
const KEY = 'sleeplog.v1';
const KINDS = { C: 'Caffeine', M: 'Medicine', E: 'Exercise', A: 'Alcohol' };
const TYPES = ['Work', 'School', 'Day Off', 'Vacation'];
const ESS_Q = [
  'Sitting and reading',
  'Watching T.V.',
  'Sitting inactive in a public place (i.e. theatre)',
  'As a passenger in a car without a break',
  'Lying down to rest in the afternoon',
  'Sitting and talking to someone',
  'Sitting quietly after lunch without alcohol',
  'In a car, while stopped for a few minutes in traffic',
];
const ESS_L = ['Never', 'Slight', 'Moderate', 'High'];

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- dates ----------
function parseISO(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }
function isoOf(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function dayDiff(a, b) { return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5); }
function rowDate(i) { const d = parseISO(state.start); d.setDate(d.getDate() + i); return d; }
function fmtTime(d) { return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
function fmtDay(d) { return d.toLocaleDateString([], { weekday: 'short', month: 'numeric', day: 'numeric' }); }
function hhmm(d) { return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
function hourLabel(h) { // h = 0..23 from noon
  const c = (h + 12) % 24;
  if (c === 12) return 'Noon';
  if (c === 0) return 'Midnight';
  return c < 12 ? `${c} AM` : `${c - 12} PM`;
}
// latest moment at clock time "HH:MM" that is <= ref
function resolveBefore(t, ref) {
  const [h, m] = t.split(':').map(Number);
  const d = new Date(ref); d.setHours(h, m, 0, 0);
  if (d > ref) d.setDate(d.getDate() - 1);
  return d;
}
// where a moment falls on the diary: row index + minutes since that row's noon
function locate(d) {
  const base = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (d.getHours() < 12) base.setDate(base.getDate() - 1);
  const i = dayDiff(parseISO(state.start), base);
  const m = ((d.getHours() * 60 + d.getMinutes()) - 720 + 1440) % 1440;
  return { i, m, ok: i >= 0 && i < 14 };
}

// ---------- state ----------
function blankDays(start) {
  const s = parseISO(start);
  return Array.from({ length: 14 }, (_, i) => {
    const d = new Date(s); d.setDate(d.getDate() + i);
    const wd = d.getDay();
    return { type: wd === 0 || wd === 6 ? 'Day Off' : 'Work', s: Array(48).fill(0), bed: [], marks: [] };
  });
}
function defaults() {
  return { v: 1, name: 'Robert Withers', start: '2026-12-13', study: '2026-12-27', days: blankDays('2026-12-13'), ess: Array(8).fill(null), pending: null, log: [] };
}
let state;
try { state = JSON.parse(localStorage.getItem(KEY)) || defaults(); } catch { state = defaults(); }
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { alert('Could not save: ' + e.message); } }
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

const undoStack = [];
function snap() { undoStack.push(JSON.stringify({ days: state.days, pending: state.pending, log: state.log, ess: state.ess })); if (undoStack.length > 40) undoStack.shift(); }
function undo() {
  const s = undoStack.pop(); if (!s) return;
  Object.assign(state, JSON.parse(s)); save(); renderAll(); hideToast();
}
function addLog(msg) { state.log.unshift({ t: Date.now(), msg }); state.log = state.log.slice(0, 40); }

// ---------- mutations ----------
let outside = 0;
function setRange(t0, t1, val) {
  if (t1 <= t0) return;
  const s = new Date(t0); s.setMinutes(s.getMinutes() < 30 ? 0 : 30, 0, 0);
  for (let t = s; t < t1; t = new Date(t.getTime() + 30 * 6e4)) {
    const end = new Date(t.getTime() + 30 * 6e4);
    const overlap = Math.min(end, t1) - Math.max(t, t0);
    if (overlap < 15 * 6e4) continue; // shade a half-hour box if 15+ of its 30 minutes count
    const loc = locate(t);
    if (!loc.ok) { outside++; continue; }
    state.days[loc.i].s[Math.floor(loc.m / 30)] = val;
  }
}
function addBed(d) {
  const loc = locate(d); if (!loc.ok) { outside++; return null; }
  const bed = state.days[loc.i].bed;
  if (!bed.includes(loc.m)) bed.push(loc.m);
  return loc;
}
function removeBed(loc) {
  if (!loc) return;
  const b = state.days[loc.i].bed; const k = b.indexOf(loc.m); if (k >= 0) b.splice(k, 1);
}
function addMark(d, k) {
  const loc = locate(d); if (!loc.ok) { outside++; return false; }
  state.days[loc.i].marks.push({ m: loc.m, k });
  return true;
}
function checkOutside() {
  if (outside) { toast(`Part of that falls outside the diary dates (${fmtDay(rowDate(0))} – ${fmtDay(rowDate(13))}) and was skipped.`, false); outside = 0; return true; }
  return false;
}

// ---------- toast & sheet ----------
let toastTimer;
function toast(msg, canUndo = true) {
  $('#toastMsg').textContent = msg; $('#toastUndo').style.display = canUndo ? '' : 'none';
  $('#toast').classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, 6000);
}
function hideToast() { $('#toast').classList.remove('on'); }
$('#toastUndo').onclick = undo;

function openSheet(html, bind) { $('#sheet').innerHTML = html; $('#sheetBg').classList.add('on'); bind($('#sheet')); }
function closeSheet() { $('#sheetBg').classList.remove('on'); }
$('#sheetBg').addEventListener('click', (e) => { if (e.target.id === 'sheetBg') closeSheet(); });

// ---------- Log view ----------
function renderHeader() {
  const today = new Date(); const n = dayDiff(parseISO(state.start), today) + 1;
  const toStudy = dayDiff(today, parseISO(state.study));
  let a = n < 1 ? `Diary starts ${fmtDay(rowDate(0))}` : n > 14 ? 'Diary complete' : `Diary day ${n} of 14`;
  let b = toStudy > 1 ? `study night in ${toStudy} days` : toStudy === 1 ? 'study night is tomorrow' : toStudy === 0 ? 'study night is tonight' : 'study done';
  $('#hdr').textContent = `${a} · ${b}`;
}
function renderNow() {
  const c = $('#nowCard');
  if (state.pending) {
    const b = new Date(state.pending.bedAt);
    c.innerHTML = `<div class="status">In bed since <b>${fmtTime(b)}</b> <span class="pill">${fmtDay(b)}</span></div>
      <p class="note">In the morning, tap below and fill in when you think you fell asleep and any time you were awake.</p>
      <button class="primary big" id="btnUp">I'm up. Log the night</button>
      <div class="row" style="justify-content:space-between;margin-top:6px"><button class="ghost" id="btnCancelBed">Cancel bedtime</button></div>`;
    $('#btnUp').onclick = () => nightSheet();
    $('#btnCancelBed').onclick = () => {
      snap(); removeBed(state.pending.loc); state.pending = null; addLog('Canceled bedtime'); save(); renderAll(); toast('Bedtime removed');
    };
  } else {
    c.innerHTML = `<button class="primary big" id="btnBed">Going to bed</button>
      <p class="note" style="margin-bottom:0">Tap this when you get into bed. It draws the bed line (|) on the diary at this time.</p>`;
    $('#btnBed').onclick = () => {
      const now = new Date(); snap();
      const loc = addBed(now);
      if (checkOutside()) { undoStack.pop(); return; }
      state.pending = { bedAt: now.getTime(), loc };
      addLog(`<b>In bed</b> ${fmtTime(now)}`); save(); renderAll(); toast(`In bed at ${fmtTime(now)}. Good night.`);
    };
  }
}
function renderRecent() {
  const ul = $('#recent');
  ul.innerHTML = state.log.length ? state.log.slice(0, 10).map((l) =>
    `<li>${l.msg} <span style="float:right">${new Date(l.t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</span></li>`).join('')
    : '<li>Nothing logged yet.</li>';
}
$$('.ev').forEach((b) => b.onclick = () => {
  const k = b.dataset.k; const ti = $('#evTime');
  const when = ti.value ? resolveBefore(ti.value, new Date()) : new Date();
  snap();
  if (!addMark(when, k)) { undoStack.pop(); checkOutside(); return; }
  addLog(`<b>${k}</b> ${KINDS[k]} ${fmtTime(when)}`); save(); ti.value = ''; renderAll();
  toast(`${KINDS[k]} logged at ${fmtTime(when)}`);
});

function timeRow(label, id, val) { return `<label class="f">${label}<input type="time" id="${id}" value="${val || ''}" required></label>`; }
function nightSheet() {
  const now = new Date(); const p = state.pending;
  const bed = p ? new Date(p.bedAt) : null;
  const asleep = bed ? new Date(Math.ceil((bed.getTime() + 15 * 6e4) / 3e5) * 3e5) : null;
  openSheet(`<h2>Log the night</h2>
    ${timeRow('Got into bed', 'nBed', bed ? hhmm(bed) : '22:30')}
    ${timeRow('Fell asleep (best guess)', 'nAsleep', asleep ? hhmm(asleep) : '22:45')}
    ${timeRow('Woke up for the day', 'nWake', hhmm(now))}
    <h2 style="margin-top:14px">Awake during the night?</h2>
    <div id="wakes"></div>
    <button class="ghost" id="addWake">+ Add a time you were awake</button>
    <p class="note">The diary shades a half-hour box when you were asleep for at least 15 of its 30 minutes.</p>
    <div class="grid2"><button id="sCancel">Cancel</button><button class="primary" id="sSave">Save night</button></div>`, (el) => {
    const addW = () => {
      const r = document.createElement('div'); r.className = 'row'; r.style.margin = '6px 0';
      r.innerHTML = `<input type="time" class="wf grow" aria-label="Awake from"> <span class="note">to</span> <input type="time" class="wt grow" aria-label="Back asleep at"> <button class="ghost" aria-label="Remove">✕</button>`;
      $('button', r).onclick = () => r.remove(); $('#wakes', el).appendChild(r);
    };
    $('#addWake', el).onclick = addW;
    $('#sCancel', el).onclick = closeSheet;
    $('#sSave', el).onclick = () => {
      const bv = $('#nBed', el).value, av = $('#nAsleep', el).value, wv = $('#nWake', el).value;
      if (!bv || !av || !wv) { alert('Fill in all three times.'); return; }
      const wake = resolveBefore(wv, new Date(Date.now() + 6e4));
      const fell = resolveBefore(av, wake);
      const bedT = resolveBefore(bv, new Date(fell.getTime() + 6e4));
      if (wake - fell > 20 * 3600e3) { alert('That works out to more than 20 hours asleep. Check the times.'); return; }
      snap();
      if (p) removeBed(p.loc);
      addBed(bedT);
      setRange(fell, wake, 1);
      let nw = 0;
      $$('#wakes .row', el).forEach((r) => {
        const f = $('.wf', r).value, t = $('.wt', r).value; if (!f || !t) return;
        const to = resolveBefore(t, wake), from = resolveBefore(f, to);
        setRange(from, to, 0); nw++;
      });
      state.pending = null;
      addLog(`<b>Night</b> bed ${fmtTime(bedT)}, asleep ${fmtTime(fell)}, up ${fmtTime(wake)}${nw ? `, ${nw} wake-up${nw > 1 ? 's' : ''}` : ''}`);
      save(); closeSheet(); renderAll();
      if (!checkOutside()) toast('Night saved');
    };
  });
}
function napSheet() {
  const now = new Date(); const s = new Date(now.getTime() - 30 * 6e4);
  openSheet(`<h2>Log a nap</h2>
    ${timeRow('Fell asleep', 'pFrom', hhmm(s))}
    ${timeRow('Woke up', 'pTo', hhmm(now))}
    <div class="grid2" style="margin-top:12px"><button id="sCancel">Cancel</button><button class="primary" id="sSave">Save nap</button></div>`, (el) => {
    $('#sCancel', el).onclick = closeSheet;
    $('#sSave', el).onclick = () => {
      const to = resolveBefore($('#pTo', el).value, new Date(Date.now() + 6e4));
      const from = resolveBefore($('#pFrom', el).value, to);
      snap(); setRange(from, to, 1);
      addLog(`<b>Nap</b> ${fmtTime(from)}–${fmtTime(to)}`); save(); closeSheet(); renderAll();
      if (!checkOutside()) toast('Nap saved');
    };
  });
}
$('#btnNight').onclick = nightSheet;
$('#btnNap').onclick = napSheet;

// ---------- Diary view ----------
let sel = null;
function renderOverview() {
  const now = locate(new Date());
  $('#overview').innerHTML = state.days.map((d, i) => {
    const dt = rowDate(i);
    const cells = d.s.map((v, j) => `<i class="${v ? 's' : ''}${j % 2 === 0 ? ' hr' : ''}"></i>`).join('');
    const beds = d.bed.map((m) => `<span class="bl" style="left:${(m / 1440 * 100).toFixed(2)}%"></span>`).join('');
    const byH = {}; d.marks.forEach((mk) => { const h = Math.floor(mk.m / 60); byH[h] = (byH[h] || '') + (byH[h] && byH[h].includes(mk.k) ? '' : mk.k); });
    const mks = Object.entries(byH).map(([h, s]) => `<span class="mk" style="left:${((+h + .5) / 24 * 100).toFixed(2)}%">${s}</span>`).join('');
    return `<div class="ovr${now.ok && now.i === i ? ' today' : ''}" data-i="${i}"><div class="d"><b>${dt.toLocaleDateString([], { weekday: 'short' })}</b> ${dt.getMonth() + 1}/${dt.getDate()}</div><div class="bar">${cells}${beds}${mks}</div></div>`;
  }).join('');
  $$('.ovr').forEach((r) => r.onclick = () => { sel = +r.dataset.i; renderDay(); $('#dayCard').scrollIntoView({ behavior: 'smooth' }); });
}
function renderDay() {
  const c = $('#dayCard');
  if (sel === null) { c.style.display = 'none'; return; }
  c.style.display = '';
  const d = state.days[sel], dt = rowDate(sel), nx = rowDate(sel + 1);
  let h = `<div class="row" style="justify-content:space-between"><h2 style="margin:0">${fmtDay(dt)} noon → ${fmtDay(nx)} noon</h2><button class="ghost" id="dClose">Done</button></div>
    <label class="f">Type of day <select id="dType">${TYPES.map((t) => `<option${t === d.type ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
    <p class="note">Tap a half-hour to shade it as asleep. Letters mark caffeine, medicine, exercise and alcohol in that hour. | is the bed line.</p>`;
  for (let hr = 0; hr < 24; hr++) {
    const a = d.s[hr * 2], b = d.s[hr * 2 + 1];
    const ks = new Set(d.marks.filter((m) => Math.floor(m.m / 60) === hr).map((m) => m.k));
    const bed = d.bed.find((m) => Math.floor(m / 60) === hr);
    h += `<div class="hrrow" data-h="${hr}"><div class="lbl">${hourLabel(hr)}</div>
      <button class="half${a ? ' s' : ''}" data-j="${hr * 2}">:00</button><button class="half${b ? ' s' : ''}" data-j="${hr * 2 + 1}">:30</button>
      <div class="chips">${'CMEA'.split('').map((k) => `<button class="chip${ks.has(k) ? ' on' : ''}" data-k="${k}" aria-label="${KINDS[k]}">${k}</button>`).join('')}<button class="chip bed${bed !== undefined ? ' on' : ''}" data-bed="1" aria-label="Bed line">|</button></div></div>`;
    if (bed !== undefined) {
      const mins = [0, 15, 30, 45]; const cur = bed % 60; if (!mins.includes(cur)) mins.push(cur); mins.sort((x, y) => x - y);
      h += `<select class="bedmin" data-h="${hr}" aria-label="Bed line minute">${mins.map((m) => `<option value="${m}"${m === cur ? ' selected' : ''}>bed line at :${String(m).padStart(2, '0')}</option>`).join('')}</select>`;
    }
  }
  c.innerHTML = h;
  $('#dClose').onclick = () => { sel = null; renderDay(); };
  $('#dType').onchange = (e) => { snap(); d.type = e.target.value; save(); };
  $$('.half', c).forEach((b) => b.onclick = () => { snap(); const j = +b.dataset.j; d.s[j] = d.s[j] ? 0 : 1; save(); b.classList.toggle('s'); renderOverview(); });
  $$('.chip', c).forEach((b) => b.onclick = () => {
    const hr = +b.closest('.hrrow').dataset.h; snap();
    if (b.dataset.bed) {
      const k = d.bed.findIndex((m) => Math.floor(m / 60) === hr);
      if (k >= 0) d.bed.splice(k, 1); else d.bed.push(hr * 60);
    } else {
      const k = b.dataset.k; const has = d.marks.some((m) => m.k === k && Math.floor(m.m / 60) === hr);
      if (has) d.marks = d.marks.filter((m) => !(m.k === k && Math.floor(m.m / 60) === hr));
      else d.marks.push({ m: hr * 60, k });
    }
    save(); renderDay(); renderOverview();
  });
  $$('.bedmin', c).forEach((s) => s.onchange = () => {
    const hr = +s.dataset.h; snap(); const k = d.bed.findIndex((m) => Math.floor(m / 60) === hr);
    if (k >= 0) d.bed[k] = hr * 60 + +s.value; save(); renderOverview();
  });
}

// ---------- Epworth ----------
function renderEss() {
  $('#essQs').innerHTML = ESS_Q.map((q, i) => `<div class="q"><p>${esc(q)}</p><div class="seg">${[0, 1, 2, 3].map((v) =>
    `<button data-q="${i}" data-v="${v}" class="${state.ess[i] === v ? 'on' : ''}">${v}<small>${ESS_L[v]}</small></button>`).join('')}</div></div>`).join('');
  $$('#essQs button').forEach((b) => b.onclick = () => { state.ess[+b.dataset.q] = +b.dataset.v; save(); renderEss(); });
  const done = state.ess.filter((v) => v !== null).length;
  const tot = state.ess.reduce((a, v) => a + (v || 0), 0);
  $('#essTotal').innerHTML = done === 8 ? `Total: <b>${tot}</b> of 24 (for your reference; the form has no total line, so it isn't printed)` : `${done} of 8 answered`;
}

// ---------- PDFs ----------
let lastUrl;
async function bytesOf(path) { const r = await fetch(path, { cache: 'no-cache' }); if (!r.ok) throw new Error('Could not load ' + path); return new Uint8Array(await r.arrayBuffer()); }
async function makePdf(which) {
  const msg = $('#pdfMsg'); msg.textContent = 'Building…';
  try {
    const L = window.PDFLib; const out = [];
    if (which !== 'ess') out.push(await SleepPDF.fillDiary(L, await bytesOf('forms/sleep-diary.pdf'), state));
    if (which !== 'diary') out.push(await SleepPDF.fillEpworth(L, await bytesOf('forms/epworth.pdf'), state));
    const bytes = out.length > 1 ? await SleepPDF.merge(L, out) : out[0];
    const last = (state.name || 'Patient').split(' ').slice(-1)[0];
    const name = which === 'both' ? `Sleep Study Forms - ${last}.pdf` : which === 'diary' ? `Sleep Diary - ${last}.pdf` : `Epworth Sleepiness Scale - ${last}.pdf`;
    const file = new File([bytes], name, { type: 'application/pdf' });
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    lastUrl = URL.createObjectURL(file);
    const blanks = state.ess.filter((v) => v === null).length;
    const warn = which !== 'diary' && blanks ? `<p class="note" style="color:var(--warn)">${blanks} Epworth question${blanks > 1 ? 's are' : ' is'} still blank.</p>` : '';
    msg.innerHTML = `${warn}<div class="grid2" style="margin-top:8px"><a href="${lastUrl}" target="_blank" rel="noopener" download="${esc(name)}"><button style="width:100%">Open</button></a><button class="primary" id="shareBtn">Share / Save</button></div>`;
    $('#shareBtn').onclick = async () => {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: name }); } catch (e) { if (e.name !== 'AbortError') alert(e.message); }
      } else { const a = document.createElement('a'); a.href = lastUrl; a.download = name; a.click(); }
    };
  } catch (e) { msg.textContent = 'Something went wrong: ' + e.message; }
}
$$('[data-pdf]').forEach((b) => b.onclick = () => makePdf(b.dataset.pdf));

// ---------- settings & backup ----------
function renderSettings() { $('#sName').value = state.name; $('#sStart').value = state.start; $('#sStudy').value = state.study; }
$('#sName').onchange = (e) => { state.name = e.target.value.trim(); save(); };
$('#sStart').onchange = (e) => {
  if (!e.target.value) return;
  if (!confirm('Moving the start date shifts every logged entry to a different date row. Continue?')) { renderSettings(); return; }
  state.start = e.target.value; save(); renderAll();
};
$('#sStudy').onchange = (e) => { if (e.target.value) { state.study = e.target.value; save(); renderHeader(); } };
$('#bExport').onclick = async () => {
  const f = new File([JSON.stringify(state, null, 1)], `sleep-log-backup-${isoOf(new Date())}.json`, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch {} }
  else { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); }
};
$('#bImport').onclick = () => $('#fImport').click();
$('#fImport').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const s = JSON.parse(await f.text());
    if (!s.days || s.days.length !== 14) throw new Error('Not a Sleep Log backup');
    if (!confirm('Replace everything on this phone with the backup?')) return;
    snap(); state = Object.assign(defaults(), s); save(); renderAll(); toast('Backup restored');
  } catch (err) { alert(err.message); }
  e.target.value = '';
};
$('#bReset').onclick = () => {
  if (!confirm('Erase all diary and Epworth entries? Export a backup first if you might want them.')) return;
  snap(); const n = defaults(); n.name = state.name; n.start = state.start; n.study = state.study; n.days = blankDays(state.start);
  state = n; save(); renderAll(); toast('Erased');
};

// ---------- tabs ----------
$$('.tabs button').forEach((b) => b.onclick = () => {
  $$('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
  $$('.view').forEach((v) => v.classList.toggle('on', v.id === 'v-' + b.dataset.v));
  window.scrollTo(0, 0);
});

function renderAll() { renderHeader(); renderNow(); renderRecent(); renderOverview(); renderDay(); renderEss(); renderSettings(); }
renderAll();
document.addEventListener('visibilitychange', () => { if (!document.hidden) { renderHeader(); renderNow(); renderOverview(); } });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
