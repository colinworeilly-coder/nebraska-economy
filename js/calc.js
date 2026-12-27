// Period arithmetic and transformations. Periods look like 2026-11, 2026-Q3 or 2025.
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

export function time(p) {               // position on a time axis, in years
  const y = +p.slice(0, 4), rest = p.slice(5);
  if (!rest) return y;
  return rest[0] === 'Q' ? y + (rest[1] - 1) / 4 : y + (rest - 1) / 12;
}
export function name(p, short) {
  const y = p.slice(0, 4), rest = p.slice(5);
  if (!rest) return y;
  if (rest[0] === 'Q') return `${rest} ${y}`;
  const m = MONTHS[rest - 1];
  return `${short ? m.slice(0, 3) : m} ${y}`;
}
export const yearBefore = p => `${p.slice(0, 4) - 1}${p.slice(4)}`;
export function next(p) {
  const y = +p.slice(0, 4), rest = p.slice(5);
  if (!rest) return `${y + 1}`;
  if (rest[0] === 'Q') return rest === 'Q4' ? `${y + 1}-Q1` : `${y}-Q${+rest[1] + 1}`;
  return rest === '12' ? `${y + 1}-01` : `${y}-${String(+rest + 1).padStart(2, '0')}`;
}
export const last = pts => Object.keys(pts).sort().at(-1);
const pick = (pts, f) => {
  const out = {};
  for (const p of Object.keys(pts).sort()) { const v = f(p); if (v !== undefined && Number.isFinite(v)) out[p] = v; }
  return out;
};
export const growth = pts => pick(pts, p => pts[yearBefore(p)] ? (pts[p] / pts[yearBefore(p)] - 1) * 100 : undefined);
export const ratio = (a, b, k = 1) => pick(a, p => b[p] ? a[p] / b[p] * k : undefined);
export const scale = (pts, k) => pick(pts, p => pts[p] * k);
export function rolling12(pts) {        // sum of 12 consecutive months; undefined if any is missing
  const lastOf = {};
  for (const p of Object.keys(pts)) {
    let q = `${p.slice(0, 4) - 1}${p.slice(4)}`, sum = 0;
    for (let i = 0; i < 12; i++) { q = next(q); sum += pts[q]; }
    if (Number.isFinite(sum)) lastOf[p] = sum;
  }
  return lastOf;
}
// Newest period that every series has, so areas are never compared at different dates.
export function common(list) {
  const sets = list.map(x => new Set(Object.keys(x)));
  return [...(sets[0] || [])].filter(p => sets.every(s => s.has(p))).sort().at(-1);
}
