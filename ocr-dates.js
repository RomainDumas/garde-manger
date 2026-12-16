// Trouve une date de péremption dans un texte lu sur un emballage (reconnaissance de caractères).
// Formats : 12/05/2027, 12.05.27, 12-05-2027, 12 05 2027, 12/05 (année déduite), 05/2027 et « fin 05/2027 »
// (dernier jour du mois), 12 MAI 2027, MAI 2027.
// Renvoie { date: 'AAAA-MM-JJ', all: [...] } ou null.

const MONTHS = {
  JAN: 1, JANV: 1, JANVIER: 1, FEV: 2, FEVR: 2, FEVRIER: 2, MAR: 3, MARS: 3, AVR: 4, AVRIL: 4, MAI: 5,
  JUIN: 6, JUI: 7, JUIL: 7, JUILLET: 7, AOU: 8, AOUT: 8, SEP: 9, SEPT: 9, SEPTEMBRE: 9, OCT: 10, OCTOBRE: 10,
  NOV: 11, NOVEMBRE: 11, DEC: 12, DECEMBRE: 12,
};
// Mots qui annoncent la date de péremption (DLC, DDM…)
const KEY = /(AVANT|JUSQU|DLC|DDM|DLUO|EXP|CONSOMMER|BEST|USE BY|BB)/;

const pad = (n) => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export function findExpiryDate(text, today = new Date()) {
  if (!text) return null;
  // Majuscules sans accents ; O et I/l collés à des chiffres sont des 0 et des 1 mal lus
  let t = text.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  t = t.replace(/(?<=\d)[O](?=[\d\s./-])|(?<=[\s./-])[O](?=\d)/g, '0').replace(/(?<=\d)[IL|](?=[\d\s./-])|(?<=[\s./-])[IL|](?=\d)/g, '1');

  const t0 = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const min = t0 - 7 * 86400000; // un produit à peine périmé reste lisible
  const max = t0 + 5 * 366 * 86400000;
  const found = [];
  const add = (y, m, d, index, inferred = false) => {
    if (y < 100) y += 2000;
    if (m < 1 || m > 12 || d < 1 || d > lastDay(y, m)) return;
    const ts = Date.UTC(y, m - 1, d);
    if (ts < min || ts > max) return;
    const before = t.slice(Math.max(0, index - 40), index);
    found.push({ date: `${y}-${pad(m)}-${pad(d)}`, ts, key: KEY.test(before), inferred, index });
  };

  const SEP = '[./\\- ]';
  let m;
  // JJ/MM/AAAA ou JJ/MM/AA
  const full = new RegExp(`(?<![\\d])(\\d{1,2})${SEP}\\s?(\\d{1,2})${SEP}\\s?(\\d{4}|\\d{2})(?![\\d])`, 'g');
  const taken = [];
  while ((m = full.exec(t))) { add(+m[3], +m[2], +m[1], m.index); taken.push([m.index, m.index + m[0].length]); }
  const free = (i, len) => !taken.some(([a, b]) => i < b && i + len > a);

  // MM/AAAA (date « de préférence avant fin… ») : dernier jour du mois
  const monthYear = new RegExp(`(?<![\\d./-])(\\d{1,2})${SEP}(\\d{4})(?![\\d])`, 'g');
  while ((m = monthYear.exec(t))) {
    if (!free(m.index, m[0].length)) continue;
    const y = +m[2], mo = +m[1];
    if (mo >= 1 && mo <= 12) add(y, mo, lastDay(y, mo), m.index);
  }
  // 12 MAI 2027, MAI 2027, 12 MAI
  const names = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');
  const named = new RegExp(`(?:(\\d{1,2})\\s*)?\\b(${names})\\.?\\s*(\\d{4}|\\d{2})?\\b`, 'g');
  while ((m = named.exec(t))) {
    if (!m[1] && !m[3]) continue;
    const mo = MONTHS[m[2]];
    const y = m[3] ? +m[3] : null;
    if (m[1] && y) add(y, mo, +m[1], m.index);
    else if (y) add(y < 100 ? y + 2000 : y, mo, lastDay(y < 100 ? y + 2000 : y, mo), m.index);
    else if (m[1]) { const yy = today.getFullYear(); const d = +m[1]; const ts = Date.UTC(yy, mo - 1, d); add(ts < min ? yy + 1 : yy, mo, d, m.index, true); }
  }
  // JJ/MM sans année : cette année, ou la suivante si la date est passée
  const dayMonth = /(?<![\d./-])(\d{1,2})[./-](\d{1,2})(?![\d./-]*\d)/g;
  while ((m = dayMonth.exec(t))) {
    if (!free(m.index, m[0].length)) continue;
    const d = +m[1], mo = +m[2];
    if (mo < 1 || mo > 12) continue;
    const yy = today.getFullYear();
    add(Date.UTC(yy, mo - 1, d) < min ? yy + 1 : yy, mo, d, m.index, true);
  }

  if (!found.length) return null;
  // Priorité : date annoncée par « avant », « DLC »… ; puis date complète ; puis la plus lointaine
  // (un emballage porte souvent la date de fabrication, plus ancienne)
  found.sort((a, b) => (b.key - a.key) || (a.inferred - b.inferred) || (b.ts - a.ts));
  return { date: found[0].date, all: [...new Set(found.map((f) => f.date))] };
}
