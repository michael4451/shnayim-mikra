'use strict';
// Statistics about the aliyot themselves: lengths, histogram, and a map of every parsha and aliyah.
// Uses globals from app.js (parshiot, loadBook, cmp, progress, cycle, cur, curAliyah, weekly, ...).

let aliyahData = null;   // [{ pid, i, verses, words }] for all 378 aliyot
// unit and color scale are remembered in settings (words + colors by default)
const statsPref = () => ({ unit: settings.statsUnit || 'words', heat: settings.statsHeat !== false });

function wordsOf(html) {
  const t = html
    .replace(/<span class="mam-kq-k">.*?<\/span>/g, ' ') // count the qere, not the ketiv
    .replace(/<[^>]+>/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/׀/g, ' ');
  return t.split(/[\s\u05BE]+/).filter(w => /[\u05D0-\u05EA]/.test(w)).length;
}

async function computeAliyahData() {
  if (aliyahData) return aliyahData;
  const bk = {};
  for (const k of [...new Set(parshiot.map(p => p.book))]) bk[k] = await loadBook(k);
  const list = [];
  for (const p of parshiot) {
    const b = bk[p.book];
    p.aliyot.forEach((a, i) => {
      let c = a[0][0], v = a[0][1], verses = 0, words = 0;
      while (cmp([c, v], a[1]) <= 0) {
        const ch = b[c - 1];
        if (!ch || v > ch.length) { c++; v = 1; continue; }
        verses++; words += wordsOf(ch[v - 1][0]); v++;
      }
      list.push({ pid: p.id, i, verses, words });
    });
  }
  return (aliyahData = list);
}

// Length color: green (short) → yellow (middle) → red (long), by rank among all aliyot / parshiot.
const HEAT = [[61, 154, 79], [232, 197, 71], [209, 73, 63]];
function heat(p) {
  p = Math.min(1, Math.max(0, p));
  const [a, b, t] = p < 0.5 ? [HEAT[0], HEAT[1], p * 2] : [HEAT[1], HEAT[2], (p - 0.5) * 2];
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * t)).join(',')})`;
}
// rank of x among sorted values, 0..1 (ties share the middle)
function rankOf(sorted, x) {
  let lo = 0; while (lo < sorted.length && sorted[lo] < x) lo++;
  let hi = lo; while (hi < sorted.length && sorted[hi] === x) hi++;
  return sorted.length > 1 ? ((lo + hi - 1) / 2) / (sorted.length - 1) : 0.5;
}
const sizeWord = p => (p < 1 / 3 ? 'קצרה' : p < 2 / 3 ? 'בינונית' : 'ארוכה');
const fmt = n => (Math.round(n * 10) / 10).toLocaleString('he-IL');
const isRead = (pid, i) => { const pr = progress[pid]; return !!(pr && (pr.t || 0) >= cycle().start && pr.done[i]); };
const shorterShare = (sorted, x) => {
  let k = 0; while (k < sorted.length && sorted[k] < x) k++;
  return Math.round(k / sorted.length * 100);
};
function niceStep(x) {
  const p = Math.pow(10, Math.floor(Math.log10(x))), f = x / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}
// rectangle with 4px rounded top corners, square at the baseline
function barPath(x, y, w, h) {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function histogram(vals, binSize, unitHe, avg, curVal, sorted, heatOn) {
  const W = 760, H = 250, L = 40, R = 12, T = 30, B = 36;
  const nb = Math.floor(Math.max(...vals) / binSize) + 1;
  const counts = new Array(nb).fill(0);
  vals.forEach(v => counts[Math.floor(v / binSize)]++);
  const maxC = Math.max(...counts), step = niceStep(maxC / 4), top = Math.ceil(maxC / step) * step;
  const pw = W - L - R, ph = H - T - B, bw = pw / nb;
  const y = c => T + ph - c / top * ph;
  const curBin = curVal == null ? -1 : Math.floor(curVal / binSize);
  let s = '';
  for (let t = 0; t <= top; t += step) {
    s += `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" class="grid"/>
      <text x="${L - 6}" y="${y(t)}" class="ax" text-anchor="end" dominant-baseline="middle">${t}</text>`;
  }
  const every = Math.ceil(nb / 10);
  counts.forEach((c, k) => {
    const x = L + k * bw + 1, w = bw - 2;
    if (c > 0) s += `<path d="${barPath(x, y(c), w, T + ph - y(c))}" class="${k === curBin ? 'bar cur' : 'bar'}" ${heatOn ? `style="fill:${heat(rankOf(sorted, k * binSize + binSize / 2))}"` : ''}/>`;
    if (k % every === 0) s += `<text x="${L + k * bw}" y="${T + ph + 16}" class="ax" text-anchor="middle">${k * binSize}</text>`;
    s += `<rect x="${L + k * bw}" y="${T}" width="${bw}" height="${ph}" class="hit" data-bin="${k}" data-count="${c}"
      data-from="${k * binSize}" data-to="${(k + 1) * binSize - 1}"><title>${k * binSize}–${(k + 1) * binSize - 1} ${unitHe}: ${c} עליות</title></rect>`;
  });
  s += `<line x1="${L}" x2="${W - R}" y1="${T + ph}" y2="${T + ph}" class="base"/>`;
  const ax = L + avg / binSize * bw;
  s += `<line x1="${ax}" x2="${ax}" y1="${T - 8}" y2="${T + ph}" class="avg"/>
    <text x="${ax + 4}" y="${T - 12}" class="avg-label">ממוצע ${fmt(avg)}</text>`;
  if (curBin >= 0) {
    const cx = L + (curBin + 0.5) * bw;
    s += `<text x="${cx}" y="${y(counts[curBin]) - 6}" class="cur-label" text-anchor="middle">▼ כאן</text>`;
  }
  s += `<text x="${L + pw / 2}" y="${H - 4}" class="ax" text-anchor="middle">אורך העלייה (${unitHe})</text>`;
  return `<svg class="hist" viewBox="0 0 ${W} ${H}" direction="ltr" role="img"
    aria-label="היסטוגרמה של אורך העליות ב${unitHe}">${s}</svg>`;
}

async function renderAliyahStats() {
  $('#statsTitle').textContent = 'סטטיסטיקה של העליות';
  const body = $('#statsBody');
  if (!aliyahData) body.innerHTML = '<p class="where">מחשב…</p>';
  const data = await computeAliyahData();
  if (statsTab !== 'stats' || $('#statsView').hidden) return;

  const { unit: u, heat: heatOn } = statsPref();
  const unitHe = u === 'verses' ? 'פסוקים' : 'מילים', binSize = u === 'verses' ? 5 : 50;
  const vals = data.map(x => x[u]);
  const sorted = [...vals].sort((a, b) => a - b);
  const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
  const median = (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2;
  const minA = data.reduce((m, x) => (x[u] < m[u] ? x : m)), maxA = data.reduce((m, x) => (x[u] > m[u] ? x : m));
  const nameOf = x => `${parshiot[x.pid].he} · ${ALIYA_NAMES[x.i]}`;
  const here = cur && curAliyah >= 0 ? data.find(x => x.pid === cur.id && x.i === curAliyah) : null;

  // parsha totals
  const ptot = parshiot.map(p => data.filter(x => x.pid === p.id).reduce((s, x) => s + x[u], 0));
  const pSorted = [...ptot].sort((a, b) => a - b);
  const maxP = Math.max(...ptot);
  const weekIds = weekly && weekly.ids ? weekly.ids : [];
  const readCount = data.filter(x => isRead(x.pid, x.i)).length;
  // position from the start of the Torah (1-based) for every parsha and aliyah
  const grand = ptot.reduce((s, v) => s + v, 0);
  const pStart = []; let acc = 0;
  parshiot.forEach(p => { pStart[p.id] = acc + 1; acc += ptot[p.id]; });
  const aStart = new Map(); acc = 0;
  data.forEach(x => { aStart.set(x, acc + 1); acc += x[u]; });
  const nf = n => n.toLocaleString('he-IL');
  // length rank: 1 = the longest parsha (ties share a number)
  const prank = ptot.map(v => ptot.filter(w => w > v).length + 1);
  const pctOf = n => Math.round((n - 1) / grand * 100);

  let html = `<div class="stats-controls">
      <div class="unit-seg seg" id="unitSeg">
        <button data-unit="words" class="${u === 'words' ? 'on' : ''}">לפי מילים</button>
        <button data-unit="verses" class="${u === 'verses' ? 'on' : ''}">לפי פסוקים</button>
      </div>
      <label class="heat-toggle"><input type="checkbox" id="heatToggle" ${heatOn ? 'checked' : ''}> צביעה לפי אורך</label>
    </div>
    <div class="tiles four">
      <div class="tile"><b>${fmt(avg)}</b><span>ממוצע ${unitHe} לעלייה</span></div>
      <div class="tile"><b>${fmt(median)}</b><span>חציון</span></div>
      <div class="tile"><b>${minA[u]}</b><span>הקצרה ביותר<br>${nameOf(minA)}</span></div>
      <div class="tile"><b>${maxA[u]}</b><span>הארוכה ביותר<br>${nameOf(maxA)}</span></div>
    </div>`;
  if (here) {
    html += `<p class="where here-line">העלייה שאתה קורא עכשיו (${nameOf(here)}): <b>${here[u]} ${unitHe}</b> –
      ארוכה מ־${shorterShare(sorted, here[u])}% מהעליות בתורה.</p>`;
  }
  html += `<div class="card chart-card">
      <h3>התפלגות אורך העליות (${data.length} עליות)</h3>
      ${histogram(vals, binSize, unitHe, avg, here ? here[u] : null, sorted, heatOn)}
      ${heatOn ? '<div class="heat-legend ltr"><span>קצרה</span><i></i><span>ארוכה</span></div>' : ''}
      <p class="info-line" id="histInfo">הקש על עמודה כדי לראות כמה עליות יש בטווח.</p>
    </div>
    <div class="card chart-card">
      <h3>כל הפרשות והעליות</h3>
      <p class="note" style="margin:0 0 8px">כל שורה היא פרשה, וכל חלק בה הוא עלייה לפי אורכה. המספר מימין: מקום הפרשה בדירוג האורך (1 = הארוכה ביותר). משמאל: אורך הפרשה, והמיקום שלה מתחילת התורה (${unitHe}). נקראו השנה: ${readCount} מתוך ${data.length} עליות.</p>
      ${heatOn ? '<div class="heat-legend"><span>עלייה / פרשה קצרה</span><i></i><span>ארוכה</span></div>' : ''}
      <ul class="legend inline">
        ${heatOn ? '<li><i class="done-key">✓</i>נקראה השנה</li>' : '<li><i style="background:var(--c-done)"></i>נקראה השנה</li><li><i class="track"></i>טרם נקראה</li>'}
        <li><i class="cur-key"></i>העלייה הנוכחית</li>
      </ul>
      <p class="info-line" id="mapInfo">הקש על עלייה כדי לראות את הפרטים שלה.</p>
      <div class="pmap ${heatOn ? 'heat' : 'plain'}">`;
  let lastBook = null;
  for (const p of parshiot) {
    if (p.book !== lastBook) { html += `<h4>חומש ${p.bookHe}</h4>`; lastBook = p.book; }
    const segs = data.filter(x => x.pid === p.id).map(x =>
      `<i class="seg ${isRead(x.pid, x.i) ? 'done' : ''} ${here === x ? 'cur' : ''}" style="flex:${Math.max(x[u], 0.5)} 1 0;${heatOn ? `background:${heat(rankOf(sorted, x[u]))}` : ''}"
        data-seg="${x.pid}:${x.i}" title="${ALIYA_NAMES[x.i]}: ${x[u]} ${unitHe}"></i>`).join('');
    html += `<div class="prow ${weekIds.includes(p.id) ? 'week' : ''}">
      <span class="prank" title="מקום ${prank[p.id]} באורך מתוך ${parshiot.length}">${prank[p.id]}</span>
      <span class="pname">${p.he}${weekIds.includes(p.id) ? ' <em>השבוע</em>' : ''}</span>
      <span class="pbar-wrap"><span class="pbar" style="width:${ptot[p.id] / maxP * 100}%">${segs}</span></span>
      <span class="plen" style="${heatOn ? `background:${heat(rankOf(pSorted, ptot[p.id]))}` : ''}" title="${sizeWord(rankOf(pSorted, ptot[p.id]))}">${nf(ptot[p.id])}</span>
      <span class="ppos" title="מיקום מתחילת התורה">מ־${nf(pStart[p.id])} · ${pctOf(pStart[p.id])}%</span>
    </div>`;
  }
  html += `</div></div>`;
  body.innerHTML = html;
  body._ctx = { data, sorted, pSorted, ptot, unitHe, pStart, aStart, grand, nf, pctOf, prank };
}

$('#statsBody').addEventListener('change', e => {
  if (e.target.id === 'heatToggle') { settings.statsHeat = e.target.checked; saveSettings(); renderAliyahStats(); }
});

// taps inside the statistics tab
$('#statsBody').addEventListener('click', e => {
  if (statsTab !== 'stats') return;
  const ctx = $('#statsBody')._ctx;
  const unitBtn = e.target.closest('[data-unit]');
  if (unitBtn) { settings.statsUnit = unitBtn.dataset.unit; saveSettings(); renderAliyahStats(); return; }
  const bin = e.target.closest('[data-bin]');
  if (bin && ctx) {
    const c = +bin.dataset.count;
    $('#histInfo').textContent = `${bin.dataset.from}–${bin.dataset.to} ${ctx.unitHe}: ${c} עליות (${Math.round(c / ctx.data.length * 100)}%)`;
    return;
  }
  const seg = e.target.closest('[data-seg]');
  if (seg && ctx) {
    const [pid, i] = seg.dataset.seg.split(':').map(Number);
    const p = parshiot[pid], x = ctx.data.find(d => d.pid === pid && d.i === i);
    const u = statsPref().unit;
    document.querySelectorAll('.pmap .seg.sel').forEach(s => s.classList.remove('sel'));
    seg.classList.add('sel');
    $('#mapInfo').innerHTML = `<b>פרשת ${p.he} · ${ALIYA_NAMES[i]}</b> (${p.bookHe} ${rangeHe(p, p.aliyot[i])}):
      ${x.verses} פסוקים, ${x.words} מילים – עלייה ${sizeWord(rankOf(ctx.sorted, x[u]))}, ארוכה מ־${shorterShare(ctx.sorted, x[u])}% מהעליות.
      ${isRead(pid, i) ? '✓ נקראה השנה.' : 'טרם נקראה.'}
      מתחילה ב־${ctx.unitHe === 'מילים' ? 'מילה' : 'פסוק'} ${ctx.nf(ctx.aStart.get(x))} מתחילת התורה (${ctx.pctOf(ctx.aStart.get(x))}%).
      הפרשה כולה: ${ctx.nf(ctx.ptot[pid])} ${ctx.unitHe}, מתחילה ב־${ctx.nf(ctx.pStart[pid])} מתוך ${ctx.nf(ctx.grand)} – פרשה ${sizeWord(rankOf(ctx.pSorted, ctx.ptot[pid]))}, ארוכה מ־${shorterShare(ctx.pSorted, ctx.ptot[pid])}% מהפרשות (מקום ${ctx.prank[pid]} מתוך ${parshiot.length} באורך).
      <button class="go" id="mapOpen">קרא את העלייה</button>`;
    $('#mapOpen').onclick = async () => {
      closeStats();
      await openParsha(pid, p.aliyot[i][0]);
    };
  }
});

document.querySelectorAll('#statsTabs button').forEach(b => b.onclick = () => {
  statsTab = b.dataset.tab;
  $('#statsView').scrollTop = 0;
  renderStats();
});

// ---------- expected reading time (median aliyah = settings.medianMin minutes, 8 by default) ----------
const medianMin = () => settings.medianMin || 8;
let medianWords = null;
async function getMedianWords() {
  if (medianWords) return medianWords;
  const w = (await computeAliyahData()).map(x => x.words).sort((a, b) => a - b);
  return (medianWords = (w[(w.length - 1) >> 1] + w[w.length >> 1]) / 2);
}
function fmtMin(m) {
  if (m < 1) return 'פחות מדקה';
  const r = Math.round(m);
  if (r < 60) return r === 1 ? 'דקה' : r + ' דקות';
  const h = Math.floor(r / 60), mm = r % 60;
  return (h === 1 ? 'שעה' : h === 2 ? 'שעתיים' : h + ' שעות') + (mm ? ' ו־' + mm + ' דק׳' : '');
}
async function renderTime() {
  if (!cur) return;
  const body = $('#timeBody');
  const med = await getMedianWords(), perWord = medianMin() / med;
  const all = await computeAliyahData();
  const rows = all.filter(x => x.pid === cur.id);
  const pr = prog(cur.id);
  const ai = curAliyah >= 0 ? curAliyah : 0;
  const a = rows[ai];
  // words left in the current aliyah, from the verse at the top of the screen
  const book = await loadBook(cur.book);
  const top = verseEls[topVerseIndex()];
  let left = a.words;
  if (top && +top.dataset.a === ai) {
    left = 0;
    let c = +top.dataset.c, v = +top.dataset.v;
    const end = cur.aliyot[ai][1];
    while (cmp([c, v], end) <= 0) {
      const ch = book[c - 1];
      if (!ch || v > ch.length) { c++; v = 1; continue; }
      left += wordsOf(ch[v - 1][0]); v++;
    }
  }
  const total = rows.reduce((t, x) => t + x.words, 0);
  const unread = rows.filter(x => !pr.done[x.i]).reduce((t, x) => t + x.words, 0);
  body.innerHTML = `
    <div class="time-hero">
      <div class="lbl">${ALIYA_NAMES[ai]} · פרשת ${cur.he}</div>
      <div class="big">${fmtMin(a.words * perWord)}</div>
      <div class="sub">${a.words} מילים · ${a.verses} פסוקים${left < a.words ? ` · נשארו בערך <b>${fmtMin(left * perWord)}</b> מהמקום שבו אתה נמצא` : ''}</div>
    </div>
    <div class="time-list">${rows.map(x => `
      <button class="time-row ${x.i === ai ? 'cur' : ''} ${pr.done[x.i] ? 'done' : ''}" data-go="${x.i}">
        <span class="n">${pr.done[x.i] ? '✓ ' : ''}${ALIYA_NAMES[x.i]}</span>
        <span class="tbar"><i style="width:${Math.min(100, x.words / Math.max(...rows.map(r => r.words)) * 100)}%"></i></span>
        <span class="t">${fmtMin(x.words * perWord)}</span>
      </button>`).join('')}
    </div>
    <p class="time-total">כל הפרשה: <b>${fmtMin(total * perWord)}</b>${unread && unread < total ? ` · מה שנשאר לקרוא: <b>${fmtMin(unread * perWord)}</b>` : ''}</p>
    <div class="row time-base">
      <span>עלייה באורך חציוני (${med} מילים) לוקחת לי</span>
      <div class="seg">
        <button id="medMinus" aria-label="פחות">−</button>
        <span class="val">${medianMin()} דק׳</span>
        <button id="medPlus" aria-label="יותר">+</button>
      </div>
    </div>
    <p class="note">הזמן של כל עלייה מחושב לפי מספר המילים שלה ביחס לעלייה החציונית. כולל קריאת המקרא פעמיים והתרגום.</p>`;
  body.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { closePanels(); jumpAliyah(+b.dataset.go); });
  $('#medMinus').onclick = () => { settings.medianMin = Math.max(1, medianMin() - 1); saveSettings(); renderTime(); onScroll(); };
  $('#medPlus').onclick = () => { settings.medianMin = Math.min(60, medianMin() + 1); saveSettings(); renderTime(); onScroll(); };
}
$('#btnTime').onclick = async () => { if (!cur) return; openPanel('#timePanel'); await renderTime(); };

// How the numbers of a catch-up plan are reached: the steps, then the unread aliyot of every parsha.
function planCalc(p) {
  const num = n => n.toLocaleString('en-US');
  const f = s => `<bdi dir="ltr">${s}</bdi>`;
  const rows = parshiot.filter(x => x.id <= p.last).map(x => {
    const left = aliyahData.filter(a => a.pid === x.id && unreadAtStart(a.pid, a.i));
    return { he: x.he, id: x.id, n: left.length, words: left.reduce((t, a) => t + a.words, 0) };
  }).filter(x => x.n);
  const words = rows.reduce((t, x) => t + x.words, 0), mins = w => w * medianMin() / medianWords;
  const step = (title, calc, res) => `<li><span>${title}</span><span class="calc">${calc}</span><b>${res}</b></li>`;
  const group = (title, list) => list.length ? `<tr class="grp"><th colspan="4">${title}</th></tr>` + list.map(x =>
    `<tr><td class="he">${x.he}</td><td>${x.n}</td><td>${num(x.words)}</td><td>${fmtMin(mins(x.words))}</td></tr>`).join('') : '';
  return `<details class="card plan-calc" ${settings.planCalc ? 'open' : ''}>
    <summary>פירוט החישוב</summary>
    <ol class="steps">
      ${step('עליות שנותרו', f(`${p.owed} + ${p.total - p.owed} = ${p.total}`), 'השלמה + הפרשות עד אז')}
      ${step('ימים', `${p.fromTomorrow ? 'ממחר' : 'מהיום'} ועד שבת ${f(`${p.date.getDate()}.${p.date.getMonth() + 1}`)}, כולל`, p.days)}
      ${step('עליות ביום', f(`${p.total} ÷ ${p.days} = ${(p.total / p.days).toFixed(2)}`), p.total % p.days ? `מעוגל למעלה: ${p.perDay}` : p.perDay)}
      ${step('זמן כולל', f(`${num(words)} × ${medianMin()} ÷ ${medianWords} = ${num(+p.min.toFixed(1))}`) + ' דק׳', fmtMin(p.min))}
      ${step('זמן ביום', f(`${num(+p.min.toFixed(1))} ÷ ${p.days} = ${(p.min / p.days).toFixed(1)}`) + ' דק׳', fmtMin(p.min / p.days))}
    </ol>
    <p class="note">זמן כולל = מספר המילים שנותרו × ${medianMin()} דקות ÷ ${medianWords} מילים (עלייה באורך חציוני). המילים נספרות פעם אחת, לפי המקרא; ${medianMin()} הדקות כבר כוללות שניים מקרא ואחד תרגום.${p.fromTomorrow ? '' : ' החישוב הוא לפי המצב בתחילת היום, כדי שהמכסה לא תשתנה תוך כדי קריאה.'}</p>
    <table>
      <thead><tr><th>פרשה</th><th>עליות</th><th>מילים</th><th>זמן</th></tr></thead>
      <tbody>${group('השלמת פרשות קודמות', rows.filter(x => x.id <= p.lastPast))}${group('הפרשות שייקראו עד אז', rows.filter(x => x.id > p.lastPast))}</tbody>
      <tfoot><tr><td>סה״כ</td><td>${p.total}</td><td>${num(words)}</td><td>${fmtMin(p.min)}</td></tr></tfoot>
    </table>
  </details>`;
}

// The whole plan, day by day: today's share (what was read today counts first), then every day until the last Shabbat.
// Aliyot go in the order of the Torah. Each day takes its share of what is left by then, the same way the app
// will calculate it when that day comes, and no parsha is given before its own week.
function planDays(p) {
  const pool = aliyahData.filter(x => x.pid <= p.last && unreadAtStart(x.pid, x.i));
  const readToday = pool.filter(x => isRead(x.pid, x.i));
  const spread = read => {
    const queue = pool.filter(x => !read.includes(x)), days = [];
    for (let k = 0; k < p.days; k++) {
      const date = new Date(); date.setHours(12, 0, 0, 0);
      date.setDate(date.getDate() + k + (p.fromTomorrow ? 1 : 0));
      const week = p.weeks.find(s => s.date >= date), open = p.weeks.find(s => s.date >= date && s.reg);
      const max = open ? open.id : p.last;
      let left = k ? Math.ceil(queue.length / (p.days - k)) : p.perDay - read.length;
      const list = k ? [] : [...read];
      while (left-- > 0 && queue.length && queue[0].pid <= max) list.push(queue.shift());
      list.sort((a, b) => a.pid - b.pid || a.i - b.i);
      days.push({ date, week, list });
    }
    return days;
  };
  // aliyot read today that this morning's schedule had put on a later day -> that day
  const early = new Map();
  if (readToday.length) spread([]).slice(1).forEach(d => d.list.forEach(x => { if (readToday.includes(x)) early.set(x, d.date); }));
  return { readToday, early, days: spread(readToday) };
}
const minutesOf = list => list.reduce((t, x) => t + x.words, 0) * medianMin() / medianWords;
// rows of aliyot with length bars; a full bar is `scale` words
function aliyahRows(list, scale, early = new Map()) {
  return `<div class="today-list">${list.map(x => {
    const done = isRead(x.pid, x.i), ps = parshiot[x.pid];
    return `<div class="track-row ${done ? 'done' : ''}">
        <div class="info"><b>${ps.he} · ${ALIYA_NAMES[x.i]}</b><span>${rangeHe(ps, ps.aliyot[x.i])}</span></div>
        <div class="len"><span class="bar-w"><i style="width:${x.words / scale * 100}%"></i></span><small>${fmtMin(minutesOf([x]))}${done ? ' · נקראה ✓' : ''}${early.has(x) ? ` · הוקדמה מ${dayName(early.get(x))}` : ''}</small></div>
        <button class="go" data-open="${x.pid}:${x.i}">${done ? 'פתח' : 'קרא'}</button>
      </div>`;
  }).join('')}</div>`;
}
const dayName = d => d.toLocaleDateString('he-IL', { weekday: 'long' }) + ` ${d.getDate()}.${d.getMonth() + 1}`;
const countHe = n => (n === 1 ? 'עלייה אחת' : `${n} עליות`);
function todayCard(p, list, readToday, scale, early) {
  const todo = list.filter(x => !isRead(x.pid, x.i)), n = readToday.length;
  const status = !todo.length ? '<span class="good-msg">סיימת את המכסה להיום. כל הכבוד!</span>'
    : `${n ? `נקראו <b>${n}</b> מתוך <b>${list.length}</b> · נשארו` : `<b>${countHe(list.length)}</b> ·`} בערך <b>${fmtMin(minutesOf(todo))}</b>`;
  return `<div class="card plan-today">
    <h3>${p.fromTomorrow ? 'מה לקרוא מחר' : 'מה לקרוא היום'} <b>(${p.name})</b></h3>
    <p class="plan-goal">${status}</p>
    ${aliyahRows(list, scale, early)}
  </div>`;
}
// The whole schedule from today on, grouped by week, with today's progress; a tap on a day opens its aliyot.
function scheduleCard(p, days, readToday, early, scale) {
  while (days.length && !days[days.length - 1].list.length) days = days.slice(0, -1);
  if (!days.length) return '';
  const maxDay = Math.max(...days.map(d => minutesOf(d.list)));
  const span = l => {
    const a = l[0], b = l[l.length - 1], nm = x => `${parshiot[x.pid].he} ${ALIYA_NAMES[x.i]}`;
    return a === b ? nm(a) : a.pid === b.pid ? `${nm(a)} – ${ALIYA_NAMES[b.i]}` : `${nm(a)} – ${nm(b)}`;
  };
  const dm = d => `${d.getDate()}.${d.getMonth() + 1}`;
  const bar = (min, cls = '') => (min ? `<i class="${cls}" style="width:${min / maxDay * 100}%"></i>` : '');
  let week = null;
  return `<div class="card plan-next">
    <h3>לוח הקריאה <b>(${p.name})</b></h3>
    ${days.map((d, k) => {
      const head = d.week !== week ? `<div class="wk">עד שבת ${dm(d.week.date)}${d.week.reg ? ` · פרשת ${parshiot[d.week.id].he}` : ''}</div>` : '';
      week = d.week;
      const today = !k && !p.fromTomorrow;
      const name = `<span class="dn"><b>${today ? 'היום' : d.date.toLocaleDateString('he-IL', { weekday: 'long' })}</b><small>${today ? d.date.toLocaleDateString('he-IL', { weekday: 'long' }) + ' ' : ''}${dm(d.date)}</small></span>`;
      if (!d.list.length) return `${head}<div class="day-row off">${name}<span class="mid">אין מה להשלים ביום זה</span></div>`;
      const read = today ? readToday : [], todo = d.list.filter(x => !read.includes(x));
      const planned = d.list.filter(x => !early.has(x)), moved = read.filter(x => early.has(x));
      const what = [planned.length ? span(planned) : '', ...(moved.length > 2 ? [`${moved.length} עליות מיום אחר`] : moved.map(x => span([x])))].filter(Boolean).join(' + ');
      const val = !read.length ? `${countHe(d.list.length)}<small>${fmtMin(minutesOf(d.list))}</small>`
        : `${read.length} מתוך ${d.list.length} ${todo.length ? '' : '✓'}<small>${todo.length ? `נשארו ${fmtMin(minutesOf(todo))}` : 'היום הושלם'}</small>`;
      const progress = read.length ? `<small class="prog">${read.length === 1 ? 'נקראה עלייה אחת' : `נקראו ${read.length} עליות`}: ${read.length - moved.length} מהמכסה של היום${moved.length ? `, ${moved.length} מיום אחר` : ''}</small>` : '';
      return `${head}<details class="${today ? 'today' : ''}"><summary class="day-row">${name}
          <span class="mid"><span class="what">${what}</span><span class="bar-w">${bar(minutesOf(read), 'read')}${bar(minutesOf(todo))}</span>${progress}</span>
          <span class="val">${val}</span></summary>
        ${aliyahRows(d.list, scale, early)}</details>`;
    }).join('')}
    ${p.fromTomorrow ? '' : '<ul class="legend inline"><li><i style="background:var(--c-done)"></i>נקרא היום</li><li><i style="background:var(--c-owed)"></i>נשאר לקרוא</li></ul>'}
    <p class="note">הקש על יום כדי לראות את העליות שלו. עלייה שקראת היום מתוך יום אחר נספרת במכסה של היום, ושאר הלוח מתעדכן בהתאם.</p>
  </div>`;
}

// ---------- catching-up tab: choose a time span, see what it takes per day ----------
async function renderPlan() {
  $('#statsTitle').textContent = 'חזרה לקצב של פרשת השבוע';
  const body = $('#statsBody');
  if (!medianWords) body.innerHTML = '<p class="where">מחשב…</p>';
  try { await getMedianWords(); } catch {
    if (statsTab === 'plan') body.innerHTML = '<p class="where">לא ניתן לטעון את הטקסטים. יש להתחבר לאינטרנט ולנסות שוב.</p>';
    return;
  }
  if (statsTab !== 'plan' || $('#statsView').hidden) return;
  const plans = catchUpPlans();
  if (!plans) { body.innerHTML = '<p class="where good-msg">אין מה להשלים: אתה בקצב של פרשת השבוע. כל הכבוד!</p>'; return; }
  for (const p of plans) {
    p.min = aliyahData.reduce((m, x) => m + (x.pid <= p.last && unreadAtStart(x.pid, x.i) ? x.words : 0), 0) * medianMin() / medianWords;
    p.perDay = Math.ceil(p.total / p.days);
  }
  const aliyot = n => (n === 1 ? 'עלייה אחת' : `${n} עליות`);
  const maxDay = Math.max(...plans.map(p => p.min / p.days));
  const sel = Math.min(settings.planWeeks ?? 1, plans.length - 1), p = plans[sel], next = p.total - p.owed;
  const { days, readToday, early } = planDays(p);
  // a full aliyah bar is the longest one in the plan, but never less than twice the median aliyah
  const scale = Math.max(2 * medianWords, ...days.flatMap(d => d.list.map(x => x.words)));
  const day = p.date.toLocaleDateString('he-IL', { day: 'numeric', month: 'long' });
  body.innerHTML = `
    <div class="card">
      <h3>תוך כמה זמן תרצה לחזור לקצב?</h3>
      <div class="plan-opts">${plans.map((x, i) => `
        <button class="plan-opt ${i === sel ? 'on' : ''}" data-plan="${i}" aria-pressed="${i === sel}">
          <span class="nm">${x.name}</span>
          <span class="bar-w"><i style="width:${x.min / x.days / maxDay * 100}%"></i></span>
          <span class="val">${fmtMin(x.min / x.days)}<small>${aliyot(x.perDay)} ביום</small></span>
        </button>`).join('')}
      </div>
      <p class="note">אורך הפס: זמן קריאה ממוצע ליום. הקש על שורה לפרטים.</p>
    </div>
    ${todayCard(p, days[0].list, readToday, scale, early)}
    ${scheduleCard(p, days, readToday, early, scale)}
    <div class="card plan-detail">
      <h3>התוכנית: <b>${p.name}</b></h3>
      <p class="plan-goal">עד שבת, ${day} · כולל פרשת ${parshiot[p.last].he}</p>
      <div class="plan-big">
        <div class="tile"><b>${p.perDay}</b><span>${p.perDay === 1 ? 'עלייה' : 'עליות'} ביום${p.total % p.days ? ` (בממוצע ${(p.total / p.days).toFixed(1)})` : ''}</span></div>
        <div class="tile"><b>${fmtMin(p.min / p.days)}</b><span>קריאה ביום, בממוצע</span></div>
      </div>
      <div class="tiles">
        <div class="tile"><b>${p.total}</b><span>${readToday.length ? `עליות בתחילת היום (עכשיו ${p.total - readToday.length})` : 'עליות נותרו'}</span></div>
        <div class="tile"><b>${fmtMin(p.min)}</b><span>זמן קריאה כולל</span></div>
        <div class="tile"><b>${p.days}</b><span>ימים, ${p.fromTomorrow ? 'החל ממחר' : 'כולל היום'}</span></div>
      </div>
      <div class="plan-split" role="img" aria-label="${p.owed} עליות להשלמה, ${next} עליות של הפרשות עד אז">
        <i style="flex:${p.owed}"></i>${next ? `<i class="next" style="flex:${next}"></i>` : ''}
      </div>
      <ul class="legend">
        <li><i style="background:var(--c-owed)"></i>השלמת פרשות קודמות<b>${p.owed}</b></li>
        <li><i class="track"></i>הפרשות שייקראו עד אז<b>${next}</b></li>
      </ul>
    </div>
    ${planCalc(p)}
    <div class="row time-base">
      <span>עלייה באורך חציוני (${medianWords} מילים) לוקחת לי</span>
      <div class="seg">
        <button data-med="-1" aria-label="פחות">−</button>
        <span class="val">${medianMin()} דק׳</span>
        <button data-med="1" aria-label="יותר">+</button>
      </div>
    </div>
    <p class="note">הזמנים משוערים לפי אורך העליות שנותרו, כולל קריאת המקרא פעמיים והתרגום.</p>`;
  $('.plan-calc').ontoggle = e => { settings.planCalc = e.target.open; saveSettings(); };
  body.querySelectorAll('[data-open]').forEach(b => b.onclick = () => {
    const [pid, i] = b.dataset.open.split(':').map(Number);
    closeStats(); openAliyah(pid, i);
  });
  body.querySelectorAll('[data-plan]').forEach(b => b.onclick = () => { settings.planWeeks = +b.dataset.plan; saveSettings(); renderPlan(); });
  body.querySelectorAll('[data-med]').forEach(b => b.onclick = () => {
    settings.medianMin = Math.min(60, Math.max(1, medianMin() + +b.dataset.med)); saveSettings(); renderPlan(); onScroll();
  });
}

// ---------- ranking tab: histogram by words + all aliyot from the longest to the shortest ----------
async function renderRanking() {
  $('#statsTitle').textContent = 'דירוג העליות לפי אורך';
  const body = $('#statsBody');
  if (!aliyahData) body.innerHTML = '<p class="where">מחשב…</p>';
  const data = await computeAliyahData(), med = await getMedianWords();
  if (statsTab !== 'rank' || $('#statsView').hidden) return;
  const heatOn = statsPref().heat, binSize = 50;
  const vals = data.map(x => x.words), sorted = [...vals].sort((a, b) => a - b);
  const avg = vals.reduce((t, v) => t + v, 0) / vals.length, max = sorted[sorted.length - 1];
  // longest first; equal lengths share a place and keep the order of the Torah
  const list = [...data].sort((a, b) => b.words - a.words || a.pid - b.pid || a.i - b.i);
  let place = 0;
  const places = list.map((x, k) => (place = k && list[k - 1].words === x.words ? place : k + 1));
  const isHere = x => !!cur && x.pid === cur.id && x.i === curAliyah;
  const hereIdx = list.findIndex(isHere);
  body.innerHTML = `
    <div class="card chart-card">
      <h3>כל ${data.length} העליות שבתורה לפי מספר מילים</h3>
      ${histogram(vals, binSize, 'מילים', avg, hereIdx >= 0 ? list[hereIdx].words : null, sorted, heatOn)}
      <p class="info-line" id="rankInfo">הקש על עמודה כדי לראות ברשימה רק את העליות שבטווח שלה.</p>
    </div>
    <div class="card chart-card">
      <h3>מהארוכה ביותר לקצרה ביותר</h3>
      <div class="rank-tools">
        ${hereIdx >= 0 ? `<button class="textbtn" id="rankHere">העלייה הנוכחית: מקום ${places[hereIdx]}</button>` : ''}
        <button class="textbtn" id="rankAll" hidden>הצג את כל העליות</button>
      </div>
      <ul class="legend inline"><li><i style="background:var(--c-done)"></i>נקראה השנה (${data.filter(x => isRead(x.pid, x.i)).length} מתוך ${data.length})</li></ul>
      <div class="rank-list">${list.map((x, k) => `
        <button class="rank-row ${isHere(x) ? 'cur' : ''} ${isRead(x.pid, x.i) ? 'done' : ''}" data-rank="${x.pid}:${x.i}" data-words="${x.words}">
          <span class="pl">${places[k]}</span>
          <span class="nm"><b>${parshiot[x.pid].he}</b> · ${ALIYA_NAMES[x.i]}${isRead(x.pid, x.i) ? ' <em>✓</em>' : ''}</span>
          <span class="rbar"><i style="width:${x.words / max * 100}%${heatOn ? ';background:' + heat(rankOf(sorted, x.words)) : ''}"></i></span>
          <span class="wd">${x.words} מילים</span>
          <span class="mn">${fmtMin(x.words * medianMin() / med)}</span>
        </button>`).join('')}
      </div>
    </div>`;
  const rows = [...body.querySelectorAll('.rank-row')];
  const filter = (from, to) => rows.forEach(r => { r.hidden = +r.dataset.words < from || +r.dataset.words > to; });
  const showAll = () => {
    filter(0, Infinity);
    $('#rankAll').hidden = true;
    $('#rankInfo').textContent = 'הקש על עמודה כדי לראות ברשימה רק את העליות שבטווח שלה.';
  };
  body.querySelectorAll('[data-bin]').forEach(b => b.onclick = () => {
    if (!+b.dataset.count) return;
    filter(+b.dataset.from, +b.dataset.to);
    $('#rankAll').hidden = false;
    $('#rankInfo').textContent = `${b.dataset.from}–${b.dataset.to} מילים: ${b.dataset.count} עליות. הרשימה למטה מציגה רק אותן.`;
  });
  $('#rankAll').onclick = showAll;
  if (hereIdx >= 0) $('#rankHere').onclick = () => { showAll(); rows[hereIdx].scrollIntoView({ block: 'center' }); };
  rows.forEach(r => r.onclick = async () => {
    const [pid, i] = r.dataset.rank.split(':').map(Number);
    closeStats();
    await openParsha(pid, parshiot[pid].aliyot[i][0]);
  });
}
