// Downloads Torah text (Miqra according to the Masorah, with te'amim),
// Targum Onkelos and the parsha/aliyah structure from Sefaria,
// and writes compact JSON files into ../data for offline use.
// Run once: node scripts/build-data.mjs
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const BOOKS = [
  { key: 'Genesis', he: 'בראשית' },
  { key: 'Exodus', he: 'שמות' },
  { key: 'Leviticus', he: 'ויקרא' },
  { key: 'Numbers', he: 'במדבר' },
  { key: 'Deuteronomy', he: 'דברים' },
];
const PARSHA_HE = {
  'Bereshit': 'בראשית', 'Noach': 'נח', 'Lech Lecha': 'לך לך', 'Vayera': 'וירא', 'Chayei Sara': 'חיי שרה',
  'Toldot': 'תולדות', 'Vayetzei': 'ויצא', 'Vayishlach': 'וישלח', 'Vayeshev': 'וישב', 'Miketz': 'מקץ',
  'Vayigash': 'ויגש', 'Vayechi': 'ויחי', 'Shemot': 'שמות', 'Vaera': 'וארא', 'Bo': 'בא', 'Beshalach': 'בשלח',
  'Yitro': 'יתרו', 'Mishpatim': 'משפטים', 'Terumah': 'תרומה', 'Tetzaveh': 'תצוה', 'Ki Tisa': 'כי תשא',
  'Vayakhel': 'ויקהל', 'Pekudei': 'פקודי', 'Vayikra': 'ויקרא', 'Tzav': 'צו', 'Shmini': 'שמיני',
  'Tazria': 'תזריע', 'Metzora': 'מצורע', 'Achrei Mot': 'אחרי מות', 'Kedoshim': 'קדושים', 'Emor': 'אמור',
  'Behar': 'בהר', 'Bechukotai': 'בחוקותי', 'Bamidbar': 'במדבר', 'Nasso': 'נשא', "Beha'alotcha": 'בהעלותך',
  "Sh'lach": 'שלח לך', 'Korach': 'קרח', 'Chukat': 'חקת', 'Balak': 'בלק', 'Pinchas': 'פינחס', 'Matot': 'מטות',
  'Masei': 'מסעי', 'Devarim': 'דברים', 'Vaetchanan': 'ואתחנן', 'Eikev': 'עקב', "Re'eh": 'ראה',
  'Shoftim': 'שופטים', 'Ki Teitzei': 'כי תצא', 'Ki Tavo': 'כי תבוא', 'Nitzavim': 'נצבים',
  'Vayeilech': 'וילך', "Ha'Azinu": 'האזינו', "V'Zot HaBerachah": 'וזאת הברכה',
};

async function getJSON(url) {
  for (let i = 0; i < 8; i++) {
    const r = await fetch(url);
    if (r.ok) return r.json();
    await new Promise(res => setTimeout(res, 3000 * (i + 1)));
  }
  throw new Error('Failed: ' + url);
}

// Keep only the markup the app styles; drop everything else.
function cleanMikra(s) {
  return s
    .replace(/&thinsp;/g, '\u2009')
    .replace(/&nbsp;/g, ' ')
    .replace(/<br\s*\/?>/g, '')
    .replace(/<(\/?)(big|small)>/g, '<$1$2>')
    .replace(/<b>(׀)<\/b>/g, '<small>$1</small>')
    .replace(/<\/?b>/g, '')
    .trim();
}
function cleanTargum(s) {
  return s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}
// "Genesis 1:1-2:3" -> [[1,1],[2,3]]
function parseRange(ref) {
  const m = ref.match(/(\d+):(\d+)(?:[-–](?:(\d+):)?(\d+))?$/);
  const c1 = +m[1], v1 = +m[2];
  const c2 = m[3] ? +m[3] : c1, v2 = m[4] ? +m[4] : v1;
  return [[c1, v1], [c2, v2]];
}

const parshiot = [];
for (const book of BOOKS) {
  console.log('Book', book.key);
  const index = await getJSON(`https://www.sefaria.org/api/v2/raw/index/${book.key}`);
  const nCh = index.schema.lengths[0];
  // Whole-book requests sometimes fail; fall back to one chapter at a time.
  async function getBook(title, version) {
    const v = version ? `?version=${encodeURIComponent(version)}` : '';
    try {
      return (await getJSON(`https://www.sefaria.org/api/v3/texts/${encodeURIComponent(title)}${v}`)).versions[0].text;
    } catch {
      console.log('  per-chapter fallback for', title);
      const out = [];
      for (let c = 1; c <= nCh; c++) {
        out.push((await getJSON(`https://www.sefaria.org/api/v3/texts/${encodeURIComponent(title + ' ' + c)}${v}`)).versions[0].text);
      }
      return out;
    }
  }
  const M = await getBook(book.key, 'hebrew|Miqra according to the Masorah');
  const T = await getBook('Onkelos ' + book.key);
  if (M.length !== nCh || T.length !== nCh) throw new Error(`chapter count mismatch ${M.length}/${T.length}/${nCh}`);
  const chapters = M.map((ch, ci) => ch.map((v, vi) => {
    const t = (T[ci] && T[ci][vi]) || '';
    if (!t) console.warn('  missing targum', ci + 1, vi + 1);
    return [cleanMikra(v), cleanTargum(t)];
  }));
  await writeFile(path.join(OUT, `${book.key}.json`), JSON.stringify(chapters));
  for (const node of index.alt_structs.Parasha.nodes) {
    const he = PARSHA_HE[node.sharedTitle];
    if (!he) throw new Error('No Hebrew name for ' + node.sharedTitle);
    parshiot.push({
      id: parshiot.length,
      en: node.sharedTitle,
      he,
      book: book.key,
      bookHe: book.he,
      range: parseRange(node.wholeRef),
      aliyot: node.refs.map(parseRange),
    });
  }
}
await writeFile(path.join(OUT, 'parshiot.json'), JSON.stringify(parshiot, null, 1));
console.log('Done:', parshiot.length, 'parshiot');
