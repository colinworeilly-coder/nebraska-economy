import { time, name, yearBefore, last, growth, ratio, scale, rolling12, common } from './calc.js';
import { el, timeChart, barChart } from './charts.js';

const get = f => fetch(f, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(f); return r.json(); });
const SOURCES = {
  bls: 'Bureau of Labor Statistics', bea: 'Bureau of Economic Analysis', fhfa: 'Federal Housing Finance Agency',
  census: 'Census Bureau', nass: 'USDA National Agricultural Statistics Service',
};
const num = (v, d = 0) => Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const neg = v => v < 0 ? '−' : '';
const zeroSafe = (v, d) => +v.toFixed(d) === 0 ? 0 : v;        // never print "−0.0"
const pct = v => { v = zeroSafe(v, 1); return `${neg(v)}${num(v, 1)}%`; };
const signed = (v, d = 1) => { v = zeroSafe(v, d); return `${v > 0 ? '+' : neg(v)}${num(v, d)}`; };
const count = v => `${neg(v)}${num(v)}`;
const usd = d => v => `${neg(v)}$${num(v, d)}`;
const axisPct = v => `${neg(v)}${+Math.abs(v).toFixed(1)}%`;

let site, config, status, data = {}, state;

const pts = k => data[k]?.points || {};
const has = (...ks) => ks.every(k => Object.keys(pts(k)).length);
const isPrelim = (k, p) => data[k]?.preliminary?.includes(p);

/* ---- What differs between the two views ---- */
function view(a) {
  const omaha = a === 'omaha', adj = omaha ? 'nsa' : 'sa';
  return {
    a, omaha, label: omaha ? 'Omaha metro' : 'Nebraska',
    unemp: x => `${x}.unemp_${adj}`,
    unempNote: omaha ? 'Not seasonally adjusted, for both areas' : 'Seasonally adjusted',
    gdpKey: x => omaha ? `${x}.gdp_real_a` : `${x}.gdp_real_q`,
    gdpTitle: 'Real GDP growth',
    gdpNote: omaha ? 'Annual, adjusted for inflation; metro figures are estimates' : 'Change from a year earlier, adjusted for inflation',
    income: x => omaha ? ratio(pts(`${x}.income_a`), pts(`${x}.pop_a`), 1000) : pts(`${x}.income_pc_q`),
    incomeHas: omaha ? has('omaha.income_a', 'omaha.pop_a', 'us.income_a', 'us.pop_a') : has('ne.income_pc_q', 'us.income_pc_q'),
    incomeNote: omaha ? 'Annual, not adjusted for inflation' : 'Quarterly at an annual rate, not adjusted for inflation',
  };
}

/* ---- Headline figures ---- */
function tile({ label, note, points, us, key, fmt, usFmt = fmt, change }) {
  const p = common([points, us]);
  if (!p) return el('div', { class: 'tile' }, el('p', {}, label), el('p', { class: 'empty' }, 'Awaiting data'));
  return el('div', { class: 'tile' },
    el('p', {}, label), el('p', { class: 'value' }, fmt(points[p])),
    el('p', { class: 'sub' }, `${name(p)}${isPrelim(key, p) ? ', preliminary' : ''}`),
    el('p', {}, change(points, p)),
    el('p', { class: 'us' }, `U.S.: ${usFmt(us[p])}`), el('p', { class: 'sub', style: 'margin:0' }, note));
}
const pointsChange = (s, p) => s[yearBefore(p)] === undefined ? 'Year-earlier figure was not published'
  : +(s[p] - s[yearBefore(p)]).toFixed(1) === 0 ? 'Unchanged from a year earlier'
  : `${signed(s[p] - s[yearBefore(p)])} points from a year earlier`;
const growthBefore = (s, p) => s[yearBefore(p)] === undefined ? '' : `Was ${pct(s[yearBefore(p)])} a year earlier`;

function tiles(v) {
  const g = (k) => [growth(pts(`${v.a}.${k}`)), growth(pts(`us.${k}`))];
  const [jobs, jobsUs] = g('jobs_sa'), [hpi, hpiUs] = g('hpi');
  const gdp = growth(pts(v.gdpKey(v.a))), gdpUs = growth(pts(v.gdpKey('us')));
  const inc = v.income(v.a);
  return el('div', { class: 'tiles' },
    tile({ label: 'Unemployment rate', note: v.omaha ? 'Not seasonally adjusted' : 'Seasonally adjusted', points: pts(v.unemp(v.a)), us: pts(v.unemp('us')), key: v.unemp(v.a), fmt: pct, change: pointsChange }),
    tile({ label: 'Job growth', note: '12-month change, seasonally adjusted', points: jobs, us: jobsUs, key: `${v.a}.jobs_sa`, fmt: pct, change: growthBefore }),
    tile({ label: v.omaha ? 'Real GDP growth, estimated' : 'Real GDP growth', note: v.gdpNote, points: gdp, us: gdpUs, fmt: pct, change: growthBefore }),
    tile({ label: 'Income per person', note: v.incomeNote, points: inc, us: v.income('us'), fmt: usd(0), change: (s, p) => s[yearBefore(p)] ? `${signed((s[p] / s[yearBefore(p)] - 1) * 100)}% from a year earlier` : '' }),
    tile({ label: 'House price growth', note: 'Change from a year earlier, not seasonally adjusted', points: hpi, us: hpiUs, fmt: pct, change: growthBefore }));
}

/* ---- Chart cards ---- */
const later = [];                       // charts are drawn once their card has a width
function card({ title, sub, source, ready, draw, table, legend }) {
  const c = el('article', { class: 'card' }, el('h3', {}, title), el('p', { class: 'sub' }, sub));
  if (!ready) {
    c.append(el('p', { class: 'empty' }, `Awaiting data from the ${SOURCES[source]}.`));
    return c;
  }
  if (legend) c.append(el('div', { class: 'legend' }, ...legend.map(l => el('span', {}, el('span', { class: 'key', style: `background:${l.color}` }), l.label))));
  const plot = el('div', { class: 'plot' }), hold = el('div', { class: 'table', hidden: '', tabindex: 0 });
  c.append(plot);
  later.push(() => draw(plot));
  const btn = el('button', { type: 'button', 'aria-expanded': 'false', 'aria-label': `Table: ${title}`, onclick() {
    if (!hold.firstChild) {
      const [head, ...rows] = table();
      hold.append(el('table', {}, el('thead', {}, el('tr', {}, ...head.map(h => el('th', { scope: 'col' }, h)))),
        el('tbody', {}, ...rows.map(r => el('tr', {}, ...r.map(x => el('td', {}, typeof x === 'number' ? x.toLocaleString('en-US', { maximumFractionDigits: 2 }) : x)))))));
    }
    hold.hidden = !hold.hidden;
    btn.setAttribute('aria-expanded', String(!hold.hidden)); btn.textContent = hold.hidden ? 'Table' : 'Hide table';
  } }, 'Table');
  const csv = el('button', { type: 'button', 'aria-label': `Download data: ${title}`, onclick() {
    const text = [[title], [sub], [`Source: ${SOURCES[source]}`], ...table()].map(r => r.map(x => /[",\n]/.test(x) ? `"${String(x).replaceAll('"', '""')}"` : x).join(',')).join('\n');
    const a = el('a', { href: URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/csv' })), download: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } }, 'Download');
  c.append(el('div', { class: 'foot' }, el('span', {}, `Source: ${SOURCES[source]}`), el('span', {}, btn, csv)), hold);
  return c;
}
function lines({ title, sub, source, series, fmt, axisFmt, columns, unit }) {
  const ready = series.every(s => Object.keys(s.points).length);
  const newest = ready && Math.max(...series.map(s => time(last(s.points))));
  return card({
    title, sub, source, ready, legend: series.length > 1 ? series : null,
    draw: plot => timeChart(plot, { title, series, fmt, axisFmt, columns, from: Math.max(2010, newest - state.range) }),
    table() {
      const ps = [...new Set(series.flatMap(s => Object.keys(s.points)))].sort().reverse();
      return [['Period', ...series.map(s => `${s.label}${unit ? ` (${unit})` : ''}`)], ...ps.map(p => [name(p), ...series.map(s => s.points[p] ?? 'n/a')])];
    },
  });
}
function bars({ title, sub, source, rows, fmt, head }) {
  return card({
    title, sub, source, ready: rows.length > 0,
    draw: plot => barChart(plot, { title, rows, fmt }),
    table: () => [head, ...rows.map(r => [r.label, r.value, ...(r.extra || []).map(e => e.raw)])],
  });
}
const P = 'var(--primary)', C = 'var(--comparison)', M = 'var(--muted)';
const pair = (v, a, us) => [{ label: v.label, color: P, points: a }, { label: 'United States', color: C, points: us }];
const section = (title, note, cls, ...cards) => el('section', {}, el('h2', {}, title), note && el('p', { class: 'note' }, note), el('div', { class: `charts ${cls}` }, ...cards));

function industry(v) {
  const code = Object.keys(config.sectors), k = (x, c) => `${x}.sector.${c}`;
  const ok = has(k(v.a, 'total'), k('us', 'total'), ...code.flatMap(c => [k(v.a, c), k('us', c)]));
  const p = ok && common(['total', ...code].flatMap(c => [pts(k(v.a, c)), pts(k('us', c))]));
  const q = p && yearBefore(p), share = (x, c) => pts(k(x, c))[p] / pts(k(x, 'total'))[p] * 100;
  const base = p ? code.map(c => ({ c, label: config.sectors[c], color: P })) : [];
  const shares = base.map(r => { const us = share('us', r.c); return { ...r, value: share(v.a, r.c), extra: [{ label: 'United States', value: pct(us), raw: us }] }; }).sort((a, b) => b.value - a.value);
  const change = base.filter(r => pts(k(v.a, r.c))[q] !== undefined).map(r => {
    const now = pts(k(v.a, r.c))[p], then = pts(k(v.a, r.c))[q], g = (now / then - 1) * 100;
    return { ...r, value: Math.round((now - then) * 1000), extra: [{ label: 'change', value: `${signed(g)}%`, raw: g }] };
  }).sort((a, b) => b.value - a.value);
  const when = p ? name(p) : '';
  return section('Industry mix', 'Jobs by place of work, not seasonally adjusted. Farm jobs and the self-employed are not counted.', '',
    bars({ title: 'Share of jobs by industry', sub: `Percent of nonfarm jobs, ${when}`, source: 'bls', rows: shares, fmt: pct, head: ['Industry', `${v.label} (%)`, 'United States (%)'] }),
    bars({ title: 'Which industries are adding jobs', sub: `Change in jobs over 12 months to ${when}`, source: 'bls', rows: change, fmt: x => signed(x, 0), head: ['Industry', 'Change in jobs', 'Change (%)'] }));
}
function peers(v) {
  const areas = [v.a, ...config.peers[v.a], 'us'];
  const rank = (title, sub, source, key, f, fmt, low) => {
    const s = areas.map(a => f(pts(key(a)))), p = s.every(x => Object.keys(x).length) && common(s);
    const rows = p ? areas.map((a, i) => ({ label: config.areas[a], strong: a === v.a, color: a === v.a ? P : a === 'us' ? C : M, value: s[i][p] })).sort((x, y) => low ? x.value - y.value : y.value - x.value) : [];
    return bars({ title, sub: p ? `${sub}, ${name(p)}` : sub, source, rows, fmt, head: ['Area', '%'] });
  };
  const same = x => x;
  return section('How we compare', v.omaha ? 'Omaha and nearby metro areas. Each chart uses the latest period available for every area.' : 'Nebraska and neighboring states. Each chart uses the latest period available for every area.', '',
    rank('Unemployment rate', v.omaha ? 'Not seasonally adjusted' : 'Seasonally adjusted', 'bls', v.unemp, same, pct, true),
    rank('Job growth', '12-month change, seasonally adjusted', 'bls', a => `${a}.jobs_sa`, growth, pct),
    rank(v.gdpTitle, v.gdpNote, 'bea', v.gdpKey, growth, pct),
    rank('House price growth', 'Change from a year earlier', 'fhfa', a => `${a}.hpi`, growth, pct));
}

function render() {
  const v = view(state.view), a = v.a, main = document.getElementById('main'), top = scrollY;
  document.querySelectorAll('.controls button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.value === String(state[b.closest('fieldset').id]))));
  later.length = 0;
  const price = (k, title, unit, d, us) => lines({ title, sub: `Price received by ${us ? 'U.S.' : 'Nebraska'} farmers, dollars per ${unit}`, source: 'nass', series: [{ label: us ? 'United States' : 'Nebraska', color: us ? C : P, points: pts(`${us ? 'us' : 'ne'}.price_${k}`) }], fmt: usd(2), axisFmt: usd(d), unit: '$' });
  main.replaceChildren(
    tiles(v),
    section('Labor market', null, '',
      lines({ title: 'Unemployment rate', sub: v.unempNote, source: 'bls', series: pair(v, pts(v.unemp(a)), pts(v.unemp('us'))), fmt: pct, axisFmt: axisPct, unit: '%' }),
      lines({ title: 'Job growth', sub: '12-month change in nonfarm jobs, seasonally adjusted', source: 'bls', series: pair(v, growth(pts(`${a}.jobs_sa`)), growth(pts('us.jobs_sa'))), fmt: pct, axisFmt: axisPct, unit: '%' })),
    section('Output and income', v.omaha ? 'Federal statistics no longer include metro totals, so Omaha figures are built from its eight counties. Real GDP growth is our estimate, combining the official county figures with the same type of formula used for national GDP.' : null, '',
      lines({ title: v.gdpTitle, sub: v.gdpNote, source: 'bea', series: pair(v, growth(pts(v.gdpKey(a))), growth(pts(v.gdpKey('us')))), fmt: pct, axisFmt: axisPct, unit: '%' }),
      lines({ title: 'Income per person', sub: v.incomeNote, source: 'bea', series: v.incomeHas ? pair(v, v.income(a), v.income('us')) : [{ points: {} }], fmt: usd(0), axisFmt: x => `$${num(x / 1000)}K`, unit: '$' })),
    industry(v),
    section('Housing', null, '',
      lines({ title: 'House price growth', sub: 'Change from a year earlier, sales and refinancings', source: 'fhfa', series: pair(v, growth(pts(`${a}.hpi`)), growth(pts('us.hpi'))), fmt: pct, axisFmt: axisPct, unit: '%' }),
      lines({ title: 'New homes authorized', sub: `Housing units permitted in ${v.omaha ? 'the Omaha metro' : 'Nebraska'}, 12-month total, as first published`, source: 'census',
        series: [{ label: 'Single-family', color: P, points: rolling12(pts(`${a}.permits_single`)) }, { label: 'Two or more units', color: C, points: rolling12(pts(`${a}.permits_multi`)) }], fmt: count, unit: 'units' })),
    section('Agriculture', 'Statewide figures in both views, except cattle: USDA stopped publishing Nebraska cattle prices after 2010, so the U.S. price is shown. Prices are not adjusted for inflation.', '',
      lines({ title: 'Nebraska farm income', sub: 'Annual, billions of dollars, not adjusted for inflation', source: 'bea', columns: true, series: [{ label: 'Farm income', color: P, points: scale(pts('ne.farm_income_a'), .001) }], fmt: x => `${usd(1)(x)} billion`, axisFmt: x => `${neg(x)}$${+Math.abs(x).toFixed(1)}B`, unit: '$ billions' }),
      price('corn', 'Corn price', 'bushel', 2), price('soybeans', 'Soybean price', 'bushel', 0), price('cattle', 'U.S. steer and heifer price', 'hundredweight', 0, true)),
    peers(v));
  later.forEach(f => f());
  scrollTo(0, top);
  footer();
}

function footer() {
  const latest = Object.entries(status.sources).filter(([, s]) => s.state === 'failed').map(([k, s]) => `${SOURCES[k]}${s.succeeded ? ` (last full update ${day(s.succeeded)})` : ''}`);
  document.getElementById('footer').replaceChildren(
    el('p', {}, `Sources last checked ${day(status.checked)}.${latest.length ? ` Some figures may be out of date because the latest update was incomplete: ${latest.join('; ')}.` : ''}`),
    el('p', {}, 'The Omaha metro is Douglas, Sarpy, Cass, Saunders and Washington counties in Nebraska and Pottawattamie, Mills and Harrison counties in Iowa, which include Council Bluffs.'),
    el('p', {}, 'Some October 2025 labor figures were never published because of the federal government shutdown, which leaves gaps in the unemployment charts.'),
    el('p', {}, 'This product uses the NASS API but is not endorsed or certified by NASS. BLS.gov cannot vouch for the data or analyses derived from these data after the data have been retrieved from BLS.gov.'));
}
const day = d => new Date(`${d}T12:00`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

async function start() {
  [site, config, status] = await Promise.all([get('config/site.json'), get('config/series.json'), get('data/status.json')]);
  await Promise.all(Object.keys(SOURCES).filter(s => status.sources[s]?.changed)         // skip sources that have never loaded
    .map(async s => Object.assign(data, await get(`data/${s}.json`))));
  document.title = document.getElementById('title').textContent = site.title;
  document.getElementById('subtitle').textContent = site.subtitle;
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const paint = () => { for (const [k, c] of Object.entries(site.colors[dark.matches ? 'dark' : 'light'])) document.documentElement.style.setProperty(`--${k}`, c); };
  paint(); dark.addEventListener('change', paint);
  const q = new URLSearchParams(location.search);
  state = { view: q.get('view') === 'ne' ? 'ne' : 'omaha', range: [5, 10, 99].includes(+q.get('years')) ? +q.get('years') : 10 };
  document.querySelectorAll('.controls button').forEach(b => b.addEventListener('click', () => {
    const f = b.closest('fieldset').id;
    state[f] = f === 'range' ? +b.dataset.value : b.dataset.value;
    history.replaceState(null, '', `?view=${state.view}&years=${state.range}`);
    render();
  }));
  render();
  let w = innerWidth, t;
  addEventListener('resize', () => { if (innerWidth !== w) { w = innerWidth; clearTimeout(t); t = setTimeout(render, 150); } });
}
start().catch(e => { console.error(e); document.getElementById('main').replaceChildren(el('p', { class: 'empty' }, 'The figures could not be loaded. Please try again shortly.')); });
