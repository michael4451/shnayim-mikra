'use strict';

const ALIYA_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שביעי'];

// ---------- storage ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem('smt:' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('smt:' + k, JSON.stringify(v)); } catch {} },
};
const settings = Object.assign(
  { fontSize: 28, theme: 'light', teamim: false, font: 'noto-serif', layout: 'blocks', diaspora: false, wake: true },
  store.get('settings', {})
);
const progress = store.get('progress', {}); // pid -> { done: [7 bools], last: [c,v], t: timestamp }
const state = store.get('state', { pid: null });
const saveSettings = () => store.set('settings', settings);
// settings version 2: te'amim are off by default (also for settings saved before)
if (!settings.sv || settings.sv < 2) { settings.teamim = false; settings.sv = 2; saveSettings(); }

// Reading fonts. The first four are bundled (work offline everywhere); the rest are built into the iPad.
const FONTS = [
  { id: 'noto-serif', he: 'נוטו סריף', css: "'Noto Serif Hebrew'" },
  { id: 'ezra', he: 'עזרא (כמו בחומש)', css: "'Ezra SIL'" },
  { id: 'frank', he: 'פרנק־רוהל', css: "'Frank Ruhl Libre'" },
  { id: 'david', he: 'דוד', css: "'David Libre'" },
  { id: 'noto-sans', he: 'נוטו סנס', css: "'Noto Sans Hebrew'" },
  { id: 'times', he: 'טיימס (של האייפד)', css: "'Times New Roman'" },
  { id: 'peninim', he: 'פנינים (של האייפד)', css: "'New Peninim MT'" },
  { id: 'arial', he: 'אריאל (של האייפד)', css: "'Arial Hebrew'" },
];
const saveProgress = () => store.set('progress', progress);
const saveState = () => store.set('state', state);

// ---------- helpers ----------
const $ = s => document.querySelector(s);
const cmp = (a, b) => a[0] - b[0] || a[1] - b[1];
function heb(n) {
  const ones = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'];
  const tens = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'];
  const hund = ['', 'ק', 'ר', 'ש', 'ת'];
  let s = '';
  if (n >= 100) { s += hund[Math.floor(n / 100)]; n %= 100; }
  if (n === 15) return s + 'טו';
  if (n === 16) return s + 'טז';
  return s + tens[Math.floor(n / 10)] + ones[n % 10];
}
const refHe = (p, cv) => `${p.bookHe} ${heb(cv[0])}, ${heb(cv[1])}`;
const rangeHe = (p, r) => `${heb(r[0][0])}, ${heb(r[0][1])} – ${heb(r[1][0])}, ${heb(r[1][1])}`;
const stripTeamim = s => s.replace(/[\u0591-\u05AF\u05BD]/g, '').replace(/<small>׀<\/small>/g, '');
function esc(s) { return s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }

let toastTimer;
function toast(msg, btnText, onClick, ms = 5000) {
  const t = $('#toast');
  t.innerHTML = '';
  t.append(document.createTextNode(msg));
  if (btnText) {
    const b = document.createElement('button');
    b.textContent = btnText;
    b.onclick = () => { t.hidden = true; onClick(); };
    t.append(b);
  }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}

// ---------- data ----------
let parshiot = [];
const books = {};
const loadBook = key => (books[key] ||= fetch(`data/${key}.json`).then(r => {
  if (!r.ok) throw new Error('load ' + key);
  return r.json();
}));

// ---------- yearly cycle (starts on Simchat Torah, 22 Tishrei) ----------
const hebFmt = new Intl.DateTimeFormat('en-u-ca-hebrew', { year: 'numeric', month: 'long', day: 'numeric' });
function hebParts(d) { const o = {}; for (const x of hebFmt.formatToParts(d)) o[x.type] = x.value; return o; }
function hebYear(y) {
  let n = y % 1000, s = '';
  while (n >= 400) { s += 'ת'; n -= 400; }
  s += heb(n);
  return s.length > 1 ? s.slice(0, -1) + '״' + s.slice(-1) : s + '׳';
}
let cycleCache = null;
function cycle() {
  const today = new Date().toDateString();
  if (cycleCache && cycleCache.day === today) return cycleCache;
  const d = new Date(); d.setHours(12, 0, 0, 0);
  for (let i = 0; i < 400; i++) {
    const h = hebParts(d);
    if (/^Tishri/.test(h.month) && +h.day === 22) {
      const start = new Date(d); start.setHours(0, 0, 0, 0);
      return (cycleCache = { day: today, start: start.getTime(), year: +h.year, label: hebYear(+h.year) });
    }
    d.setDate(d.getDate() - 1);
  }
  return (cycleCache = { day: today, start: 0, year: 0, label: '' });
}
// Number of aliyot marked as read this year in a parsha.
function doneCount(pid) {
  const pr = progress[pid];
  return pr && (pr.t || 0) >= cycle().start ? pr.done.filter(Boolean).length : 0;
}
// Parshiot before this week's parsha (this year) that are not fully read.
function deficit() {
  const w = weekly;
  if (!w || !w.ids || !w.ids.length) return null;
  const first = Math.min(...w.ids);
  const past = parshiot.filter(p => p.id < first && p.id !== 53);
  return {
    past,
    owed: past.filter(p => doneCount(p.id) < 7),
    thisWeek: w.ids.map(id => parshiot[id]),
    current: w.week === weekKey(),
  };
}
function updateStatsBtn() { /* the header button stays neutral */ }
function miniBar(pid) {
  const pr = progress[pid], ok = pr && (pr.t || 0) >= cycle().start;
  return '<span class="mini">' + [0, 1, 2, 3, 4, 5, 6].map(i => `<i class="${ok && pr.done[i] ? 'on' : ''}"></i>`).join('') + '</span>';
}

// Donut chart: segments drawn clockwise from 12 o'clock over a gray track, 2px gaps between them.
function donut(segs, total, size, center, sub) {
  const sw = size * 0.13, r = (size - sw) / 2, C = 2 * Math.PI * r, cx = size / 2;
  const nonzero = segs.filter(s => s.value > 0).length;
  const gap = nonzero > 1 || (nonzero === 1 && segs.find(s => s.value > 0).value < total) ? 3 : 0;
  let offset = 0, arcs = '';
  for (const s of segs) {
    if (s.value <= 0) continue;
    const len = Math.max(0, s.value / total * C - gap);
    arcs += `<circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${s.color}" stroke-width="${sw}"
      stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-offset - gap / 2}" stroke-linecap="butt"
      transform="rotate(-90 ${cx} ${cx})"><title>${s.label}: ${s.value}</title></circle>`;
    offset += s.value / total * C;
  }
  return `<svg class="donut" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="${center} ${sub}">
    <circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="var(--track)" stroke-width="${sw}"/>
    ${arcs}
    <text x="${cx}" y="${cx}" text-anchor="middle" class="d-big" font-size="${size * (center.length > 5 ? 0.15 : 0.2)}">${center}</text>
    <text x="${cx}" y="${cx + size * 0.13}" text-anchor="middle" class="d-sub" font-size="${Math.max(12, size * 0.07)}">${sub}</text>
  </svg>`;
}

function openStats() {
  statsTab = 'progress';
  renderStats();
  $('#statsView').hidden = false;
  $('#statsView').scrollTop = 0;
  document.body.classList.add('in-view');
  fetchWeekly().then(() => { if (!$('#statsView').hidden) renderStats(); });
}
function closeStats() {
  $('#statsView').hidden = true;
  document.body.classList.remove('in-view');
}

// Aliyot read this year, and aliyot still owed before this week's parsha.
function aliyotCard(d) {
  const read = parshiot.reduce((s, p) => s + doneCount(p.id), 0);
  const owed = d.past.reduce((s, p) => s + 7 - doneCount(p.id), 0);
  const week = d.thisWeek.reduce((s, p) => s + doneCount(p.id), 0);
  const total = parshiot.length * 7;
  return `<div class="card aliyot-card">
    <h3>עליות</h3>
    <div class="tiles">
      <div class="tile"><b>${read}</b><span>עליות נקראו השנה</span></div>
      <div class="tile"><b>${owed}</b><span>עליות נשארו להשלים עד השבוע</span></div>
      <div class="tile"><b>${week}/${7 * d.thisWeek.length}</b><span>עליות בפרשת השבוע</span></div>
    </div>
    <div class="bar-total" role="img" aria-label="${read} מתוך ${total} עליות"><div style="width:${read / total * 100}%"></div></div>
    <p class="note" style="margin-top:6px">${read} מתוך ${total} עליות בתורה</p>
  </div>`;
}

// ---------- catching up with the weekly parsha ----------
// Every Shabbat of the cycle that starts on 22 Tishrei `start`, with the last parsha id read by then.
// Computed locally so that it covers the coming weeks and works offline.
function shabbatSchedule(start, diaspora) {
  const d = new Date(start); d.setHours(12, 0, 0, 0);
  const all = [];      // { date, reg: has a weekly parsha }
  let leap = false, beforePesach = 0, pesachShabbat = false, shavuot2Shabbat = false, afterRH = 0, reg = 0;
  for (let i = 0; i < 400; i++) {
    d.setDate(d.getDate() + 1);
    const sat = d.getDay() === 6;
    if (!sat && i % 7) continue; // weekdays matter only for spotting a leap year
    const h = hebParts(d), day = +h.day, tishri = /^Tishri/.test(h.month) && i > 300;
    if (h.month === 'Adar II') leap = true;
    if (tishri && day >= 15) break;
    if (!sat) continue;
    const pesach = h.month === 'Nisan' && day >= 15 && day <= (diaspora ? 22 : 21);
    const shavuot = h.month === 'Sivan' && (day === 6 || (diaspora && day === 7));
    if (h.month === 'Nisan' && day === 15) pesachShabbat = true;
    if (shavuot && day === 7) shavuot2Shabbat = true;
    const isReg = !pesach && !shavuot && !(tishri && (day === 1 || day === 10));
    if (isReg) {
      reg++;
      if (tishri) afterRH++;
      if (/^(Tishri|Heshvan|Kislev|Tevet|Shevat|Adar|Adar I|Adar II)$/.test(h.month) && !tishri || (h.month === 'Nisan' && day < 15)) beforePesach++;
    }
    all.push({ date: new Date(d), reg: isReg });
  }
  const joined = new Set(); // first id of each double parsha
  if (!leap) {
    if (beforePesach < 25) joined.add(21);                 // ויקהל–פקודי
    joined.add(26); joined.add(28);                        // תזריע–מצורע, אחרי מות–קדושים
    if (diaspora || !pesachShabbat) joined.add(31);        // בהר–בחוקותי
  }
  if (shavuot2Shabbat) joined.add(38);                     // חקת–בלק
  if (afterRH < 2) joined.add(50);                         // נצבים–וילך
  if (53 - joined.size > reg) joined.add(41);              // מטות–מסעי
  let id = -1;
  for (const s of all) {
    if (s.reg) id += joined.has(id + 1) ? 2 : 1;
    s.id = id;
  }
  return all;
}

// What was already read when today began, so that today's quota stays put while aliyot are being marked.
let dayStart = store.get('dayStart', null); // { day, read: ['pid:i'] }
function ensureDayStart() {
  const day = new Date().toDateString();
  if (dayStart && dayStart.day === day) return;
  const read = [];
  for (const p of parshiot) for (let i = 0; i < 7; i++) if (isRead(p.id, i)) read.push(`${p.id}:${i}`);
  dayStart = { day, read };
  store.set('dayStart', dayStart);
}
// Unread when today's reading began. On Shabbat the plan starts tomorrow, so it is simply what is unread now.
function unreadAtStart(pid, i) {
  if (!isRead(pid, i)) return true;
  return new Date().getDay() !== 6 && !dayStart.read.includes(`${pid}:${i}`);
}

// Plans for being level with the weekly parsha by the 1st–4th coming Shabbat; null when nothing is owed.
function catchUpPlans() {
  ensureDayStart();
  const today = new Date(); today.setHours(12, 0, 0, 0);
  const all = shabbatSchedule(cycle().start, settings.diaspora);
  const from = all.findIndex(s => s.date > today); // on Shabbat itself the plan starts tomorrow
  if (from < 1) return null;
  const left = last => parshiot.reduce((n, p) => n + (p.id <= last ? [0, 1, 2, 3, 4, 5, 6].filter(i => unreadAtStart(p.id, i)).length : 0), 0);
  const lastPast = all[from - 1].id, owed = left(lastPast);
  if (!owed) return null;
  const names = ['שבוע', 'שבועיים', '3 שבועות', '4 שבועות'];
  return all.slice(from, from + 4).map((s, i) => ({
    name: names[i], date: s.date, last: s.id, lastPast, owed, total: left(s.id),
    days: Math.round((s.date - today) / 864e5) + (today.getDay() === 6 ? 0 : 1),
    fromTomorrow: today.getDay() === 6,
  }));
}

let statsTab = 'progress'; // 'progress' | 'plan' | 'stats' | 'rank'
function renderStats() {
  document.querySelectorAll('#statsTabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === statsTab));
  if (statsTab === 'plan') { renderPlan(); return; }         // stats.js
  if (statsTab === 'stats') { renderAliyahStats(); return; } // stats.js
  if (statsTab === 'rank') { renderRanking(); return; }      // stats.js
  const c = cycle(), d = deficit();
  $('#statsTitle').textContent = c.label ? `מעקב התקדמות · שנת ${c.label}` : 'מעקב התקדמות';
  const css = getComputedStyle(document.documentElement);
  const cDone = css.getPropertyValue('--c-done').trim(), cOwed = css.getPropertyValue('--c-owed').trim();
  const completed = parshiot.filter(p => doneCount(p.id) === 7).length;
  // the year's numbers are counted in parshiot or in aliyot (toggle in the card)
  const byAliyot = settings.progressUnit === 'aliyot';
  const yearTotal = parshiot.length * (byAliyot ? 7 : 1);
  const yearDone = byAliyot ? parshiot.reduce((s, p) => s + doneCount(p.id), 0) : completed;
  const yearSub = byAliyot ? 'עליות נקראו' : 'פרשות הושלמו';
  const doneLabel = byAliyot ? 'נקראו' : 'הושלמו';
  const unitToggle = `<div class="seg year-unit" role="group" aria-label="הצגת הנתונים">
          <button data-punit="parshiot" class="${byAliyot ? '' : 'on'}" aria-pressed="${!byAliyot}">לפי פרשיות</button>
          <button data-punit="aliyot" class="${byAliyot ? 'on' : ''}" aria-pressed="${byAliyot}">לפי עליות</button>
        </div>`;
  const row = p => {
    const n = doneCount(p.id);
    return `<div class="debt-row ${n === 7 ? 'ok' : ''}">
      <div class="info"><b>${p.he}</b> <span>${n === 7 ? 'הושלמה ✓' : n ? `${n}/7 עליות` : 'לא התחלת'}</span>${miniBar(p.id)}</div>
      <button class="go" data-read="${p.id}">${n === 7 ? 'פתח' : n ? 'המשך' : 'קרא'}</button>
    </div>`;
  };
  let html = '';
  if (!d) {
    html = `<div class="cards"><div class="card">${unitToggle}${donut([{ value: yearDone, color: cDone, label: doneLabel }], yearTotal, 220, `${yearDone}/${yearTotal}`, yearSub)}</div></div>
      <p class="where">פרשת השבוע עדיין לא ידועה. יש להתחבר לאינטרנט פעם אחת כדי לחשב מה נשאר להשלים.</p>`;
  } else {
    const owed = d.owed.length;
    const yearOwed = byAliyot ? d.past.reduce((s, p) => s + 7 - doneCount(p.id), 0) : owed;
    const weekTotal = 7 * d.thisWeek.length;
    const weekN = d.thisWeek.reduce((s, p) => s + doneCount(p.id), 0);
    const upcoming = yearTotal - yearDone - yearOwed;
    html += `<div class="cards">
      <div class="card">
        <h3>השנה</h3>
        ${unitToggle}
        ${donut([
          { value: yearDone, color: cDone, label: doneLabel },
          { value: yearOwed, color: cOwed, label: 'נשארו להשלים' },
        ], yearTotal, 220, `${yearDone}/${yearTotal}`, yearSub)}
        <ul class="legend">
          <li><i style="background:${cDone}"></i>${doneLabel}<b>${yearDone}</b></li>
          <li><i style="background:${cOwed}"></i>נשארו להשלים עד השבוע<b>${yearOwed}</b></li>
          <li><i class="track"></i>${byAliyot ? 'עליות הבאות' : 'פרשות הבאות'}<b>${upcoming}</b></li>
        </ul>
      </div>
      <div class="card">
        <h3>פרשת השבוע</h3>
        ${donut([{ value: weekN, color: cDone, label: 'עליות שנקראו' }], weekTotal, 160, `${weekN}/${weekTotal}`, 'עליות')}
        <div class="week-name">${d.thisWeek.map(p => p.he).join('–')}</div>
        <button class="primary" data-read="${d.thisWeek.find(p => doneCount(p.id) < 7)?.id ?? d.thisWeek[0].id}">${weekN === weekTotal ? 'הושלמה ✓ · פתח' : weekN ? 'המשך לקרוא ←' : 'התחל לקרוא ←'}</button>
      </div>
    </div>
    ${aliyotCard(d)}
    ${d.current ? '' : '<p class="note">לפי פרשת השבוע האחרונה שנשמרה (אין חיבור לאינטרנט).</p>'}
    <h3 class="sec">נשאר להשלים${owed ? ` (${owed})` : ''}</h3>`;
    if (owed) {
      html += '<div class="list">' + d.owed.map(row).join('') + '</div>';
    } else {
      html += '<p class="where good-msg">כל הפרשות עד השבוע הושלמו. כל הכבוד!</p>';
    }
    const doneList = d.past.filter(p => doneCount(p.id) === 7);
    if (doneList.length) html += `<h3 class="sec">הושלמו השנה (${doneList.length})</h3><div class="list">${doneList.map(row).join('')}</div>`;
  }
  const body = $('#statsBody');
  body.innerHTML = html;
  body.querySelectorAll('[data-punit]').forEach(b => b.onclick = () => { settings.progressUnit = b.dataset.punit; saveSettings(); renderStats(); });
  body.querySelectorAll('[data-read]').forEach(b => b.onclick = () => { closeStats(); openParsha(+b.dataset.read); });
}

function prog(pid) {
  let p = progress[pid];
  if (!p || (p.t || 0) < cycle().start) {
    p = progress[pid] = { done: [false, false, false, false, false, false, false], last: null, t: Date.now() };
  }
  return p;
}

// ---------- reader ----------
let cur = null;          // current parsha
let verseEls = [];       // verse elements in order
let curAliyah = -1;
let curBook = null;
let aliyahWords = null;   // { cum: words before each verse of the shown aliyah, total }

function applySettings() {
  document.documentElement.dataset.theme = settings.theme;
  document.documentElement.style.setProperty('--font', settings.fontSize + 'px');
  const f = FONTS.find(x => x.id === settings.font) || FONTS[0];
  document.documentElement.style.setProperty('--hebrew', `${f.css}, 'Noto Serif Hebrew', 'Times New Roman', serif`);
  document.querySelectorAll('#fontGrid button').forEach(b => b.classList.toggle('on', b.dataset.font === f.id));
  document.body.classList.toggle('no-teamim', !settings.teamim);
  $('#reader').classList.toggle('flow', settings.layout === 'flow');
  $('#fontVal').textContent = settings.fontSize;
  $('#fontGrid').innerHTML = FONTS.map(f => `<button data-font="${f.id}" style="font-family:${f.css}, 'Noto Serif Hebrew', serif">
  <span class="sample">וַיֹּאמֶר אֱלֹהִים</span><span class="fname">${f.he}</span></button>`).join('');
$('#fontGrid').querySelectorAll('button').forEach(b => b.onclick = () => { settings.font = b.dataset.font; saveSettings(); applySettings(); rerender(); });
document.querySelectorAll('#themeSeg button').forEach(b => b.classList.toggle('on', b.dataset.theme === settings.theme));
  document.querySelectorAll('#layoutSeg button').forEach(b => b.classList.toggle('on', b.dataset.layout === settings.layout));
  $('#optTeamim').checked = settings.teamim;
  $('#optWake').checked = settings.wake;
  $('#optDiaspora').checked = settings.diaspora;
  const meta = document.querySelector('meta[name=theme-color]');
  meta.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
}

let topH = -1;
function measureTop() {
  const h = $('#topbar').getBoundingClientRect().height;
  // writing the CSS variable restyles the whole page, so only do it when it really changed
  if (h !== topH) { topH = h; document.documentElement.style.setProperty('--topH', h + 'px'); }
  return h;
}

async function openParsha(pid, target, { smooth = false } = {}) {
  const p = parshiot[pid];
  const book = await loadBook(p.book);
  curBook = book;
  cur = p;
  state.pid = pid; saveState();
  const pr = prog(pid);

  const tm = settings.teamim ? s => s : stripTeamim;
  const html = [];
  const head = `<section class="parsha-head">
    <div class="book">חומש ${p.bookHe}</div>
    <h1>פרשת ${p.he}</h1>
    <div class="range">${p.bookHe} ${rangeHe(p, p.range)}</div>
  </section>`;
  const next = parshiot[pid + 1];
  const tail = `<section class="parsha-end" id="parshaEnd">
    <h2>סוף פרשת ${p.he}</h2>
    <div class="range">${p.bookHe} ${rangeHe(p, p.range)}</div>
    ${p.id === 11 || p.id === 22 || p.id === 32 || p.id === 42 || p.id === 53 ? '<div class="chazak">חזק חזק ונתחזק</div>' : ''}
    ${next ? `<button class="next-btn" id="nextParsha">לפרשת ${next.he} ←</button>` : ''}
  </section>`;
  // closes the open aliyah: end-of-aliyah button, prev/next navigation, and the parsha end after the last one
  const closeAliyah = i => `</div><div class="aliyah-end-wrap"><button class="aliyah-end" data-i="${i}"></button></div>
    <div class="aliyah-nav">
      ${i > 0 ? `<button class="nav-prev" data-to="${i - 1}">→ ${ALIYA_NAMES[i - 1]}</button>` : '<span></span>'}
      ${i < 6 ? `<button class="nav-next" data-to="${i + 1}">${ALIYA_NAMES[i + 1]} ←</button>` : '<span></span>'}
    </div>${i === 6 ? tail : ''}</section>`;

  let ai = -1;
  let c = p.range[0][0], v = p.range[0][1];
  let first = true, afterSetuma = false;
  while (cmp([c, v], p.range[1]) <= 0) {
    const chap = book[c - 1];
    if (!chap || v > chap.length) { c++; v = 1; continue; }
    const startIdx = p.aliyot.findIndex(a => a[0][0] === c && a[0][1] === v);
    if (startIdx !== -1) {
      if (ai >= 0) html.push(closeAliyah(ai));
      ai = startIdx;
      const a = p.aliyot[ai];
      html.push(`<section class="aliyah-sec" data-i="${ai}" hidden>${ai === 0 ? head : ''}<div class="aliyah-mark" id="aliyah-${ai}"><span>${ALIYA_NAMES[ai]}</span><span class="ref">${rangeHe(p, a)}</span></div><div class="aliyah-body">`);
    }
    const chapStart = v === 1 || first;
    // in the flowing layout the ס of a closed section comes before the chapter label
    if (chapStart && afterSetuma) html.push('<span class="setuma-s setuma-lead" title="פרשה סתומה">ס</span>');
    if (chapStart) html.push(`<div class="chapter">פרק ${heb(c)}</div>`);
    first = false;
    const [m, t] = chap[v - 1];
    const mm = tm(m);
    html.push(`<div class="verse${afterSetuma ? ' after-setuma' : ''}${afterSetuma && chapStart ? ' setuma-led' : ''}" id="v-${c}-${v}" data-c="${c}" data-v="${v}" data-a="${ai}">` +
      (afterSetuma ? '<span class="setuma-s" title="פרשה סתומה">ס</span>' : '') +
      `<span class="vnum">${heb(v)}</span>` +
      `<p class="m">${mm}</p><p class="m m2">${mm}</p><p class="t">${esc(t)}</p></div>`);
    // a closed section (פרשה סתומה) ends after this verse: the next verse starts a new line with a big ס
    afterSetuma = m.includes('mam-spi-samekh');
    if (afterSetuma) html.push('<div class="setuma-br"></div>');
    v++;
  }
  html.push(closeAliyah(ai));

  const reader = $('#reader');
  reader.innerHTML = html.join('');
  lastUiKey = null; lastSaved = null;
  verseEls = [];
  // "finished" moves on to the next aliyah; tapping again un-marks
  reader.querySelectorAll('.aliyah-end').forEach(b => b.onclick = () => {
    const i = +b.dataset.i, val = !pr.done[i];
    setDone(i, val);
    if (val && i < 6) showAliyah(i + 1);
  });
  reader.querySelectorAll('.aliyah-nav button').forEach(b => b.onclick = () => showAliyah(+b.dataset.to));
  if (next) $('#nextParsha').onclick = () => openParsha(pid + 1);

  // aliyah chips
  const nav = $('#aliyot');
  nav.innerHTML = p.aliyot.map((a, i) => `<button data-i="${i}">${ALIYA_NAMES[i]}</button>`).join('');
  nav.querySelectorAll('button').forEach(b => b.onclick = () => jumpAliyah(+b.dataset.i));

  $('#title').textContent = `פרשת ${p.he}`;
  document.title = `פרשת ${p.he} · שניים מקרא ואחד תרגום`;
  curAliyah = -1;
  measureTop();

  // show the right aliyah right away (not in requestAnimationFrame, which pauses in background tabs)
  if (target) scrollToVerse(target, false);
  else resumePoint(pr, false);
  onScroll();
}

// Only one aliyah is on screen at a time; scrolling stays inside it.
function showAliyah(i, toTop = true) {
  const secs = document.querySelectorAll('.aliyah-sec');
  if (!secs.length) return;
  secs.forEach(s => (s.hidden = +s.dataset.i !== i));
  const sec = document.querySelector(`.aliyah-sec[data-i="${i}"]`);
  verseEls = [...sec.querySelectorAll('.verse')];
  aliyahWords = null; // recounted lazily for the shown aliyah
  if (toTop) window.scrollTo({ top: 0 });
  onScroll();
}
function scrollToVerse(cv, smooth = true) {
  const el = document.getElementById(`v-${cv[0]}-${cv[1]}`);
  if (!el) return;
  const sec = el.closest('.aliyah-sec');
  if (sec && sec.hidden) { showAliyah(+sec.dataset.i, false); smooth = false; }
  const top = el.getBoundingClientRect().top + window.scrollY - measureTop() - 8;
  window.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' });
}
// ---------- aliyah tracking (marked by the reader) ----------
function firstUnread(pr) { return pr.done.findIndex(d => !d); }

// Where to continue: the first aliyah not marked as read.
// If the last saved spot is inside that aliyah, continue from that exact verse.
function resumePoint(pr, smooth = true) {
  const u = firstUnread(pr);
  if (u === -1) { if (pr.last) scrollToVerse(pr.last, smooth); else showAliyah(0); return; }
  if (pr.last && pr.lastA === u) { scrollToVerse(pr.last, smooth); return; }
  showAliyah(u);
}

function setDone(i, val) {
  ensureDayStart();
  const pr = prog(cur.id);
  pr.done[i] = val; pr.t = Date.now();
  saveProgress(); lastSaved = null; lastUiKey = null; onScroll();
  updateStatsBtn();
  if (!$('#trackPanel').hidden) renderTracker();
  if (val && pr.done.every(Boolean)) toast(`סיימת את פרשת ${cur.he}! ✓`);
}

function renderTracker() {
  const p = cur, pr = prog(p.id);
  const u = firstUnread(pr);
  const el = verseEls[topVerseIndex()];
  const here = el ? +el.dataset.a : -1;
  $('#trackWhere').textContent = u === -1
    ? `כל העליות בפרשת ${p.he} מסומנות כנקראו.`
    : `העלייה הבאה לקריאה: ${ALIYA_NAMES[u]} (${rangeHe(p, p.aliyot[u])})`;
  $('#trackContinue').hidden = u === -1;
  $('#trackContinue').textContent = u === -1 ? '' : `המשך ל${ALIYA_NAMES[u]} ←`;
  $('#trackList').innerHTML = p.aliyot.map((a, i) => `
    <div class="track-row ${pr.done[i] ? 'done' : ''} ${i === u ? 'next' : ''}">
      <button class="check" data-i="${i}" aria-pressed="${!!pr.done[i]}" aria-label="סימון ${ALIYA_NAMES[i]} כנקרא">${pr.done[i] ? '✓' : ''}</button>
      <div class="info"><b>${ALIYA_NAMES[i]}</b> <span>${rangeHe(p, a)}</span>
        ${i === here ? '<em>אתה כאן</em>' : ''}${i === u && i !== here ? '<em class="nx">הבאה</em>' : ''}</div>
      <button class="go" data-go="${i}">מעבר</button>
    </div>`).join('');
  $('#trackList').querySelectorAll('.check').forEach(b => b.onclick = () => setDone(+b.dataset.i, !pr.done[+b.dataset.i]));
  $('#trackList').querySelectorAll('.go').forEach(b => b.onclick = () => { closePanels(); jumpAliyah(+b.dataset.go); });
}
// marks an aliyah of any parsha, also one that is not open in the reader
function markAliyah(pid, i, val) {
  if (cur && cur.id === pid) { setDone(i, val); return; }
  ensureDayStart();
  const pr = prog(pid);
  pr.done[i] = val; pr.t = Date.now();
  saveProgress();
}
// opens an aliyah, at the saved verse if reading stopped inside it
async function openAliyah(pid, i) {
  const pr = prog(pid);
  const at = pr.last && pr.lastA === i ? pr.last : null;
  await openParsha(pid, at);
  if (!at) showAliyah(i);
}
function jumpAliyah(i) { showAliyah(i); }

// Finds the verse currently at the top of the reading area.
function topVerseIndex() {
  // first verse whose bottom is still below the top bar (i.e. the first visible verse)
  const line = measureTop() + 12;
  let lo = 0, hi = verseEls.length - 1, ans = verseEls.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = verseEls[mid].getBoundingClientRect();
    if (r.bottom > line) { ans = mid; hi = mid - 1; } else lo = mid + 1;
  }
  return ans;
}

let lastSaved = null, lastUiKey = null, saveTimer = 0, sbarDragging = false;
const setText = (el, t) => { if (el && el.textContent !== t) el.textContent = t; };
window.addEventListener('pagehide', () => saveProgress());
document.addEventListener('visibilitychange', () => { if (document.hidden) saveProgress(); });
function onScroll() {
  if (!cur || !verseEls.length) return;
  const idx = topVerseIndex();
  const el = verseEls[idx];
  const cv = [+el.dataset.c, +el.dataset.v];
  const ai = +el.dataset.a;
  const pr = prog(cur.id);


  const key = cv.join(':');
  if (key !== lastSaved) {
    lastSaved = key;
    pr.last = cv; pr.lastA = ai; pr.t = Date.now();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveProgress, 400); // don't write storage on every scroll frame
    setText($('#subtitle'), `${ALIYA_NAMES[ai] || ''} · ${refHe(cur, cv)}`);
  }

  if (ai !== curAliyah) {
    curAliyah = ai;
    const btn = $(`#aliyot button[data-i="${ai}"]`);
    if (btn && !sbarDragging) btn.scrollIntoView({ inline: 'center', block: 'nearest' });
  }
  // touch the DOM only when something actually changed
  const uiKey = cur.id + '|' + ai + '|' + pr.done.map(Number).join('');
  if (uiKey !== lastUiKey) {
    lastUiKey = uiKey;
    $('#aliyot').querySelectorAll('button').forEach((b, i) => {
      b.classList.toggle('current', i === ai);
      b.classList.toggle('done', !!pr.done[i]);
    });
    document.querySelectorAll('.aliyah-end').forEach(b => {
      const i = +b.dataset.i, d = !!pr.done[i];
      b.classList.toggle('done', d);
      setText(b, d ? `✓ קראתי את ${ALIYA_NAMES[i]}` : `סיימתי את ${ALIYA_NAMES[i]} – סמן כנקרא`);
    });
    const n = pr.done.filter(Boolean).length;
    setText($('#btnTrack'), `✓ ${n}/7`);
    $('#btnTrack').classList.toggle('all', n === 7);
  }
  if (!sbarDragging) updateScrollbar();
  const doc = document.documentElement;
  const pct = Math.min(100, Math.max(0, window.scrollY / Math.max(1, doc.scrollHeight - window.innerHeight) * 100));
  $('#progressFill').style.width = pct + '%';
  updateAliyahLeft(idx, pct);
}
// ---------- live position in the shown aliyah: % read and minutes left ----------
function countAliyahWords() {
  if (typeof wordsOf !== 'function' || !curBook) return null;
  const cum = []; let t = 0;
  for (const el of verseEls) {
    cum.push(t);
    const ch = curBook[+el.dataset.c - 1];
    t += ch && ch[+el.dataset.v - 1] ? wordsOf(ch[+el.dataset.v - 1][0]) : 0;
  }
  return { cum, total: t };
}
let medianAsked = false;
function updateAliyahLeft(idx, pagePct) {
  const out = $('#aliyahLeft');
  if (!out) return;
  if (!aliyahWords) aliyahWords = countAliyahWords();
  if (!aliyahWords || !aliyahWords.total || typeof medianWords === 'undefined') return;
  if (!medianWords) {
    if (!medianAsked) { medianAsked = true; getMedianWords().then(() => onScroll()); }
    return;
  }
  const { cum, total } = aliyahWords;
  // words before the top verse, plus the part of it already scrolled past
  const el = verseEls[idx], r = el.getBoundingClientRect();
  const frac = Math.min(1, Math.max(0, (topH + 12 - r.top) / Math.max(1, r.height)));
  const next = idx + 1 < cum.length ? cum[idx + 1] : total;
  let read = cum[idx] + (next - cum[idx]) * frac;
  if (pagePct >= 99.5) read = total; // scrolled to the very end
  const pct = Math.round(read / total * 100);
  const left = (total - read) * medianMin() / medianWords;
  const leftTxt = pct >= 100 ? 'סיימת את העלייה' : left < 1 ? 'נותרה פחות מדקה' : `נותרו ${Math.round(left)} דק׳`;
  setText(out, `${pct}% · ${leftTxt}`);
  out.style.setProperty('--p', pct + '%');
}

// ---------- always-visible scroll bar (iPad Safari hides the native one) ----------
const sbar = { top: -1, th: -1, trackH: 0 };
function updateScrollbar() {
  const bar = $('#sbar'), thumb = $('#sthumb');
  const top = measureTop() + 8;
  if (top !== sbar.top) { sbar.top = top; bar.style.top = top + 'px'; }
  const doc = document.documentElement;
  const max = doc.scrollHeight - window.innerHeight;
  const hide = max <= 4;
  if (bar.hidden !== hide) bar.hidden = hide;
  if (hide) return;
  sbar.trackH = bar.clientHeight;
  const th = Math.round(Math.max(48, sbar.trackH * (window.innerHeight / doc.scrollHeight)));
  if (th !== sbar.th) { sbar.th = th; thumb.style.height = th + 'px'; }
  placeThumb(Math.min(1, window.scrollY / max));
}
function placeThumb(f) {
  $('#sthumb').style.transform = `translate3d(0,${((sbar.trackH - sbar.th) * f).toFixed(1)}px,0)`;
}
(function dragScrollbar() {
  const bar = $('#sbar');
  let offset = 0, pendingY = null, raf = 0, maxScroll = 0, rTop = 0, range = 1;
  // one scroll per screen frame, and the thumb follows the finger directly
  const frame = () => {
    raf = 0;
    if (pendingY == null) return;
    const f = Math.min(1, Math.max(0, (pendingY - rTop - offset) / range));
    pendingY = null;
    placeThumb(f);
    window.scrollTo(0, Math.round(f * maxScroll));
  };
  const queue = y => { pendingY = y; if (!raf) raf = requestAnimationFrame(frame); };
  bar.addEventListener('pointerdown', e => {
    updateScrollbar();
    const r = bar.getBoundingClientRect(), t = $('#sthumb').getBoundingClientRect();
    rTop = r.top; range = Math.max(1, r.height - t.height);
    maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    // grab the thumb where touched; tapping the track centers the thumb there
    offset = e.clientY >= t.top && e.clientY <= t.bottom ? e.clientY - t.top : t.height / 2;
    sbarDragging = true; bar.classList.add('drag');
    bar.setPointerCapture(e.pointerId);
    queue(e.clientY);
    e.preventDefault();
  });
  bar.addEventListener('pointermove', e => {
    if (!sbarDragging) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    queue((evs.length ? evs[evs.length - 1] : e).clientY);
  });
  const end = () => {
    if (!sbarDragging) return;
    sbarDragging = false; bar.classList.remove('drag');
    requestAnimationFrame(() => onScroll());
  };
  bar.addEventListener('pointerup', end);
  bar.addEventListener('pointercancel', end);
  bar.addEventListener('lostpointercapture', end);
})();

let ticking = false;
window.addEventListener('scroll', () => {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => { ticking = false; onScroll(); });
}, { passive: true });

// Re-render keeping the reader at the same verse (after font/layout change).
async function rerender() {
  if (!cur) return;
  const el = verseEls[topVerseIndex()];
  const cv = el ? [+el.dataset.c, +el.dataset.v] : null;
  await openParsha(cur.id, cv);
}

// ---------- parsha of the week ----------
let weekly = store.get('weekly', null); // { date, diaspora, ids: [] }
function weekKey() {
  // the Shabbat that ends this week (Saturday date), local time
  const d = new Date();
  d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7));
  return d.toISOString().slice(0, 10);
}
// Calendar item -> parsha ids (a double parsha gives two ids)
function idsFromCalendar(j) {
  const item = j.calendar_items.find(x => x.title.en === 'Parashat Hashavua');
  if (!item) return null;
  const m = item.ref.match(/^(\w+) (\d+):(\d+)-(?:(\d+):)?(\d+)$/);
  if (!m) return null;
  const s = [+m[2], +m[3]], e = [m[4] ? +m[4] : +m[2], +m[5]];
  const ids = parshiot.filter(p => p.book === m[1] && cmp(p.range[0], s) >= 0 && cmp(p.range[1], e) <= 0).map(p => p.id);
  return { ids, name: item.displayValue.he };
}
async function fetchCalendar(date) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let q = `diaspora=${settings.diaspora ? 1 : 0}&timezone=${encodeURIComponent(tz)}`;
  if (date) q += `&year=${date.getFullYear()}&month=${date.getMonth() + 1}&day=${date.getDate()}`;
  const r = await fetch(`https://www.sefaria.org/api/calendars?${q}`, { cache: 'no-store' });
  return idsFromCalendar(await r.json());
}
// this week's parsha, plus next week's (needed from Shabbat Mincha on)
async function fetchWeekly() {
  const wk = weekKey();
  if (weekly && weekly.week === wk && weekly.diaspora === settings.diaspora && weekly.next) return weekly;
  try {
    const now = await fetchCalendar(null);
    if (!now) return weekly;
    const sun = new Date(wk + 'T12:00:00'); sun.setDate(sun.getDate() + 1);
    let next = null;
    try { next = await fetchCalendar(sun); } catch {}
    weekly = { week: wk, diaspora: settings.diaspora, ids: now.ids, name: now.name, next };
    store.set('weekly', weekly);
  } catch { /* offline: keep what we had */ }
  return weekly;
}

// ---------- when a parsha may be read ----------
// A parsha may be read from Mincha of the Shabbat before it. Mincha gedola = solar noon + 30 minutes,
// computed for Jerusalem (Israel setting) or the time zone's standard meridian (diaspora). Approximate.
function minchaGedola(day) {
  const y = day.getFullYear();
  const stdOffset = Math.max(new Date(y, 0, 1).getTimezoneOffset(), new Date(y, 6, 1).getTimezoneOffset());
  const lon = settings.diaspora ? -stdOffset / 4 : 35.2137;
  const doy = Math.round((Date.UTC(y, day.getMonth(), day.getDate()) - Date.UTC(y, 0, 0)) / 864e5);
  const B = 2 * Math.PI * (doy - 81) / 365;
  const eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const noonUtcMin = 720 - 4 * lon - eot;
  return new Date(Date.UTC(y, day.getMonth(), day.getDate()) + (noonUtcMin + 30) * 60000);
}
const hhmm = d => d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
// Highest parsha id that may already be read (null if unknown).
function allowedMax() {
  if (!weekly || !weekly.ids || !weekly.ids.length) return null;
  let max = Math.max(...weekly.ids);
  const nextMax = weekly.next && weekly.next.ids.length ? Math.max(...weekly.next.ids) : max + 1;
  const now = new Date();
  if (weekly.week !== weekKey()) max = nextMax; // saved data is from last week (offline)
  else if (now.getDay() === 6 && now >= minchaGedola(now)) max = nextMax;
  if (max >= 52) max = 53; // וזאת הברכה, read on Simchat Torah
  return max;
}
// When the next locked parsha opens: { name, when }
function nextUnlock() {
  if (!weekly || !weekly.next || weekly.week !== weekKey()) return null;
  const sat = new Date(weekly.week + 'T12:00:00');
  const at = minchaGedola(sat);
  if (new Date() >= at) return null;
  return { name: weekly.next.name, at };
}

// ---------- panels ----------
function openPanel(id) { $(id).hidden = false; }
function closePanels() { document.querySelectorAll('.panel').forEach(p => (p.hidden = true)); }
document.querySelectorAll('.panel').forEach(p => p.addEventListener('click', e => {
  if (e.target === p || e.target.closest('[data-close]')) closePanels();
}));

function renderList() {
  const wk = weekly && weekly.week === weekKey() ? weekly : null;
  const wEl = $('#weekly');
  if (wk && wk.ids.length) {
    wEl.innerHTML = `<button>פרשת השבוע: ${wk.name}</button>`;
    wEl.firstChild.onclick = () => { closePanels(); openParsha(wk.ids[0]); };
  } else wEl.innerHTML = '';
  const d = deficit();
  if (d) {
    const s = document.createElement('button');
    s.className = 'summary';
    s.textContent = 'מעקב התקדמות ←';
    s.onclick = () => { closePanels(); openStats(); };
    wEl.append(s);
  }

  const amax = allowedMax();
  const nu = nextUnlock();
  if (amax != null && amax < parshiot.length - 1) {
    const n = document.createElement('p');
    n.className = 'note lock-note';
    n.textContent = 'פרשות באפור עדיין לא הותרו לקריאה: מותר לקרוא פרשה רק ממנחה של השבת שלפניה.' +
      (nu ? ` פרשת ${nu.name} תותר בשבת ${nu.at.toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' })} בערך מ־${hhmm(nu.at)} (מנחה גדולה).` : '');
    wEl.append(n);
  }

  const groups = [];
  for (const p of parshiot) {
    let g = groups.find(g => g.book === p.book);
    if (!g) groups.push(g = { book: p.book, he: p.bookHe, items: [] });
    g.items.push(p);
  }
  $('#parshaList').innerHTML = groups.map(g => `<div class="book-group"><h3>חומש ${g.he}</h3><div class="grid">` +
    g.items.map(p => {
      const n = doneCount(p.id);
      const isWeek = wk && wk.ids.includes(p.id);
      const locked = amax != null && p.id > amax;
      return `<button data-pid="${p.id}" class="${cur && cur.id === p.id ? 'active' : ''} ${n === 7 ? 'complete' : ''} ${locked ? 'locked' : ''}">
        ${isWeek ? '<span class="badge">השבוע</span>' : ''}
        <span class="n">${p.he}</span><span class="p">${n === 7 ? 'הושלם ✓' : n ? `${n}/7 עליות` : ''}</span>
      </button>`;
    }).join('') + '</div></div>').join('');
  $('#parshaList').querySelectorAll('button[data-pid]').forEach(b => b.onclick = () => {
    closePanels(); openParsha(+b.dataset.pid);
  });
}

$('#btnList').onclick = async () => {
  renderList(); openPanel('#listPanel');
  const before = JSON.stringify(weekly);
  await fetchWeekly();
  if (JSON.stringify(weekly) !== before) renderList();
};
$('#btnStats').onclick = openStats;
$('#statsBack').onclick = closeStats;
$('#btnTrack').onclick = () => { if (!cur) return; renderTracker(); openPanel('#trackPanel'); };
$('#trackContinue').onclick = () => { closePanels(); resumePoint(prog(cur.id)); };
$('#trackNone').onclick = () => { const pr = prog(cur.id); pr.done.fill(false); setDone(0, false); };
$('#btnSettings').onclick = () => { openPanel('#settingsPanel'); updateOfflineStatus(); };
$('#fontMinus').onclick = () => { settings.fontSize = Math.max(16, settings.fontSize - 2); saveSettings(); applySettings(); rerender(); };
$('#fontPlus').onclick = () => { settings.fontSize = Math.min(56, settings.fontSize + 2); saveSettings(); applySettings(); rerender(); };
document.querySelectorAll('#themeSeg button').forEach(b => b.onclick = () => { settings.theme = b.dataset.theme; saveSettings(); applySettings(); });
document.querySelectorAll('#layoutSeg button').forEach(b => b.onclick = () => { settings.layout = b.dataset.layout; saveSettings(); applySettings(); rerender(); });
$('#optTeamim').onchange = e => { settings.teamim = e.target.checked; saveSettings(); applySettings(); rerender(); };
$('#optWake').onchange = e => { settings.wake = e.target.checked; saveSettings(); wake(); };
$('#optDiaspora').onchange = e => { settings.diaspora = e.target.checked; saveSettings(); weekly = null; fetchWeekly(); };
$('#resetParsha').onclick = () => {
  if (!cur || !confirm(`לאפס את ההתקדמות בפרשת ${cur.he}?`)) return;
  delete progress[cur.id]; saveProgress(); lastSaved = null; closePanels(); openParsha(cur.id, [cur.range[0][0], cur.range[0][1]]);
};

// ---------- screen wake lock ----------
let lock = null;
async function wake() {
  try {
    if (settings.wake && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      if (!lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => (lock = null)); }
    } else if (lock) { await lock.release(); lock = null; }
  } catch { lock = null; }
}
document.addEventListener('visibilitychange', wake);

// ---------- offline ----------
async function updateOfflineStatus() {
  const el = $('#offlineStatus');
  if (!('caches' in window)) { el.textContent = ''; return; }
  try {
    const keys = await caches.keys();
    let ok = false;
    for (const k of keys) {
      const c = await caches.open(k);
      if (await c.match('data/Deuteronomy.json', { ignoreSearch: true })) ok = true;
    }
    el.textContent = ok ? '✓ כל החומש שמור במכשיר וזמין גם ללא אינטרנט.' : 'שומר את החומש במכשיר לשימוש ללא אינטרנט…';
  } catch { el.textContent = ''; }
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  // When a new version takes over, reload once so the new interface shows right away.
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloaded) { reloaded = true; location.reload(); }
  });
}

// ---------- refresh ----------
// Fetches the latest version: drops the offline copy and the service worker, then reloads.
// Only this app's own: other apps on the same github.io address share the storage.
// Reading progress and settings (localStorage) are kept. Offline, it only reloads.
$('#btnRefresh').onclick = async () => {
  const btn = $('#btnRefresh');
  btn.classList.add('spin');
  if (!navigator.onLine) { location.reload(); return; }
  try {
    if ('serviceWorker' in navigator) {
      await (await navigator.serviceWorker.getRegistration())?.unregister();
    }
    if ('caches' in window) for (const k of await caches.keys()) if (k.startsWith('smt-')) await caches.delete(k);
  } catch {}
  const u = new URL(location.href);
  u.searchParams.set('r', Date.now());
  location.replace(u.pathname + u.search);
};

// ---------- start ----------
window.addEventListener('resize', () => { measureTop(); onScroll(); updateScrollbar(); });
(async function init() {
  if (location.search.includes('r=')) history.replaceState(null, '', location.pathname);
  applySettings();
  try {
    parshiot = await (await fetch('data/parshiot.json')).json();
  } catch {
    $('#reader').innerHTML = '<p style="text-align:center">לא ניתן לטעון את הנתונים. יש להתחבר לאינטרנט בפעם הראשונה.</p>';
    return;
  }
  const w = await Promise.race([fetchWeekly(), new Promise(r => setTimeout(() => r(weekly), 2500))]);
  let pid = state.pid;
  if (pid == null) pid = w && w.ids.length ? w.ids[0] : 0;
  await openParsha(pid);
  updateStatsBtn();
  wake();
  // A new week started and the reader is on a different parsha: offer to switch.
  const wk = await fetchWeekly();
  updateStatsBtn();
  if (wk && wk.ids.length && !wk.ids.includes(state.pid) && store.get('offeredWeek') !== wk.week) {
    store.set('offeredWeek', wk.week);
    toast(`פרשת השבוע: ${wk.name}`, 'מעבר', () => openParsha(wk.ids[0]), 9000);
  }
})();
