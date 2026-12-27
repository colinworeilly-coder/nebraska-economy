import { time, name, next } from './calc.js';

const NS = 'http://www.w3.org/2000/svg';
export function el(tag, attrs = {}, ...kids) {      // text always goes in as text, never as HTML
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === 'class' ? e.className = v : k.startsWith('on') ? e.addEventListener(k.slice(2), v) : e.setAttribute(k, v);
  e.append(...kids.filter(k => k != null));
  return e;
}
function svg(tag, attrs, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) k === 'style' ? e.style.cssText = v : e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
}
function ticks(lo, hi, n = 4) {
  const raw = (hi - lo || 1) / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map(k => k * mag).find(s => s >= raw * .999);
  const out = [];
  for (let i = Math.floor(lo / step + 1e-9); i <= Math.ceil(hi / step - 1e-9); i++) out.push(+(i * step).toPrecision(12));
  return out;
}
function tipBox(plot) {
  const box = el('div', { class: 'tip', hidden: '' });
  plot.append(box);
  return {
    show(x, y, head, rows) {
      box.replaceChildren(el('div', {}, head), ...rows.map(r => {
        const d = el('div', {});
        if (r.color) d.append(el('span', { class: 'key', style: `background:${r.color}` }));
        d.append(el('b', {}, r.value), ' ', r.label);
        return d;
      }));
      box.hidden = false;
      const w = plot.clientWidth;
      box.style.left = `${Math.max(0, Math.min(w - box.offsetWidth, x + (x > w / 2 ? -box.offsetWidth - 12 : 12)))}px`;
      box.style.top = `${y}px`;
    },
    hide() { box.hidden = true; },
  };
}

// series: [{label, color, points}] on one shared scale. columns: draw one series as columns.
export function timeChart(plot, { series, fmt, axisFmt = fmt, from, zero, columns, title }) {
  const W = plot.clientWidth, H = 230, L = 52, R = 14, T = 12, B = 26;
  const s = series.map(x => ({ ...x, keys: Object.keys(x.points).filter(p => time(p) >= from).sort() }));
  const all = [...new Set(s.flatMap(x => x.keys))].sort();
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', tabindex: 0, 'aria-label': `${title}. Use arrow keys to read values, or open the table.` });
  const vals = s.flatMap(x => x.keys.map(p => x.points[p]));
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (zero || columns || (lo < 0 && hi > 0)) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  const ty = ticks(lo, hi); lo = ty[0]; hi = ty.at(-1);
  const t0 = time(all[0]), t1 = time(all.at(-1)), band = columns ? (W - L - R) / all.length : 0;
  const x = p => L + band / 2 + (time(p) - t0) / (t1 - t0 || 1) * (W - L - R - band);
  const y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  for (const v of ty) {
    root.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: v === 0 ? 'axis' : 'grid' }),
      svg('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, axisFmt(v)));
  }
  const years = Math.floor(t1) - Math.ceil(t0) + 1, every = Math.ceil(years / Math.max(2, Math.floor((W - L) / 58)));
  for (let yr = Math.floor(t1); yr >= t0; yr -= every)
    root.append(svg('text', { x: x(String(yr)), y: H - 6, 'text-anchor': 'middle' }, yr));
  for (const c of s) {
    if (columns) {
      const w = Math.min(24, band - 2);
      for (const p of c.keys) {
        const a = y(Math.max(0, c.points[p])), h = Math.abs(y(c.points[p]) - y(0));
        root.append(svg('path', { d: bar(x(p) - w / 2, a, w, h, c.points[p] < 0 ? 'down' : 'up'), style: `fill:${c.color}` }));
      }
      continue;
    }
    let d = '', prev;
    for (const p of c.keys) {           // a missing period breaks the line
      d += `${prev && next(prev) === p ? 'L' : 'M'}${x(p).toFixed(1)},${y(c.points[p]).toFixed(1)}`;
      prev = p;
    }
    root.append(svg('path', { d, style: `fill:none;stroke:${c.color};stroke-width:2;stroke-linejoin:round;stroke-linecap:round` }));
    if (prev) root.append(svg('circle', { cx: x(prev), cy: y(c.points[prev]), r: 4, style: `fill:${c.color};stroke:var(--surface);stroke-width:2` }));
  }
  const cross = svg('line', { y1: T, y2: H - B, class: 'axis', visibility: 'hidden' });
  root.append(cross);
  plot.append(root);
  const tip = tipBox(plot);
  let at = all.length - 1;
  const show = i => {
    at = Math.max(0, Math.min(all.length - 1, i));
    const p = all[at], px = x(p);
    cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
    tip.show(px, 0, name(p), s.map(c => ({ color: c.color, label: c.label, value: c.points[p] === undefined ? 'not published' : fmt(c.points[p]) })));
  };
  const hide = () => { tip.hide(); cross.setAttribute('visibility', 'hidden'); };
  root.addEventListener('pointermove', e => {
    const px = e.clientX - root.getBoundingClientRect().left;
    show(all.reduce((b, p, i) => Math.abs(x(p) - px) < Math.abs(x(all[b]) - px) ? i : b, 0));
  });
  root.addEventListener('pointerleave', hide);
  root.addEventListener('focus', () => { if (root.matches(':focus-visible')) show(all.length - 1); });
  root.addEventListener('blur', hide);
  root.addEventListener('keydown', e => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (d) { e.preventDefault(); show(at + d); }
  });
}

function bar(x, y, w, h, dir) {         // rounded at the data end, square at the baseline
  const r = Math.min(4, dir === 'left' || dir === 'right' ? w : h, (dir === 'left' || dir === 'right' ? h : w) / 2);
  if (dir === 'up') return `M${x},${y + h}V${y + r}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}V${y + h}Z`;
  if (dir === 'down') return `M${x},${y}V${y + h - r}q0,${r} ${r},${r}h${w - 2 * r}q${r},0 ${r},${-r}V${y}Z`;
  if (dir === 'right') return `M${x},${y}h${w - r}q${r},0 ${r},${r}v${h - 2 * r}q0,${r} ${-r},${r}h${r - w}Z`;
  return `M${x + w},${y}h${r - w}q${-r},0 ${-r},${r}v${h - 2 * r}q0,${r} ${r},${r}h${w - r}Z`;
}

// rows: [{label, value, color, extra: [{label, value}]}]
export function barChart(plot, { rows, fmt, title }) {
  const W = plot.clientWidth, RH = 28, L = Math.min(230, W * .48), R = 8, room = 56;
  const H = rows.length * RH + 4;
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'group', 'aria-label': title });
  const lo = Math.min(0, ...rows.map(r => r.value)), hi = Math.max(0, ...rows.map(r => r.value));
  const x0 = L + (lo < 0 ? room : 8), x1 = W - R - (hi > 0 ? room : 0);
  const x = v => x0 + (v - lo) / (hi - lo || 1) * (x1 - x0);
  plot.append(root);
  const tip = tipBox(plot);
  rows.forEach((r, i) => {
    const y = i * RH + 4, a = Math.min(x(0), x(r.value)), w = Math.abs(x(r.value) - x(0));
    const g = svg('g', { tabindex: 0, role: 'img', 'aria-label': `${r.label}: ${fmt(r.value)}` });
    g.append(svg('rect', { x: 0, y: y - 4, width: W, height: RH, fill: 'transparent' }));
    const label = svg('text', { x: L, y: y + 14, 'text-anchor': 'end', class: r.strong ? 'strong' : '' }, r.label);
    g.append(label);
    const mark = svg('path', { d: bar(a, y, w, 18, r.value < 0 ? 'left' : 'right'), style: `fill:${r.color}` });
    g.append(mark, svg('text', { x: r.value < 0 ? a - 6 : a + w + 6, y: y + 14, 'text-anchor': r.value < 0 ? 'end' : 'start', class: 'strong' }, fmt(r.value)));
    root.append(g);
    if (label.getComputedTextLength() > L - 4) {
      const full = r.label;
      for (let n = full.length - 1; n > 4 && label.getComputedTextLength() > L - 4; n--) label.textContent = `${full.slice(0, n).trimEnd()}…`;
    }
    const show = () => { mark.style.opacity = .8; tip.show(W / 2, i < 2 ? (i + 1) * RH + 6 : i * RH - 58, r.label, [{ label: '', value: fmt(r.value) }, ...(r.extra || [])]); };
    const hide = () => { mark.style.opacity = 1; tip.hide(); };
    g.addEventListener('pointerenter', show); g.addEventListener('pointerleave', hide);
    g.addEventListener('focus', () => { if (g.matches(':focus-visible')) show(); }); g.addEventListener('blur', hide);
  });
  root.append(svg('line', { x1: x(0), x2: x(0), y1: 0, y2: H, class: 'axis' }));
}
