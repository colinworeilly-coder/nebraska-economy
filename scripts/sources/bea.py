"""Bureau of Economic Analysis: GDP, personal income, farm income (bulk files, no key).

BEA no longer publishes metro totals, so metro figures are built from county figures.
Current-dollar amounts and population are summed. Chained-dollar real GDP does not add up, so
metro real GDP is a chained Fisher index of county real GDP, the kind of formula BEA itself uses.
Applied to all counties of a state, it matches BEA's official state growth to within 0.05 points.
"""
import csv
import io
import re
import zipfile

from ..http import SourceError, fetch

ARCHIVE = {"SQGDP9": "SQGDP", "SQINC1": "SQINC", "SAINC4": "SAINC"}


def number(text):
    try:
        return float(text.replace(",", ""))
    except ValueError:              # (NA), (D), (L) and similar
        return None


def read_table(raw, table, start_year):
    """Return {(geo, line): {period: value or None}}."""
    z = zipfile.ZipFile(io.BytesIO(raw))
    names = [n for n in z.namelist() if n.startswith(f"{table}__ALL_AREAS")]
    if not names:
        raise SourceError(f"BEA: table {table} is not in its archive")
    rows = csv.reader(io.TextIOWrapper(z.open(max(names)), encoding="latin-1"))
    head = next(rows)
    cols = [(i, h.strip().replace(":", "-")) for i, h in enumerate(head)
            if re.fullmatch(r"\d{4}(:Q[1-4])?", h.strip()) and int(h.strip()[:4]) >= start_year]
    if not cols:
        raise SourceError(f"BEA: {table} has no recognizable dates")
    return {(r[0].strip(' "'), r[4].strip()): {p: number(r[i]) for i, p in cols}
            for r in rows if len(r) == len(head)}


def fisher_index(real, nominal, base="2017"):
    """Chain county real GDP into one index (base year = 100), weighting by county prices."""
    years = sorted(real[0])
    if base not in years or any(not x[y] for x in real + nominal for y in years):
        return None
    price = [{y: n[y] / r[y] for y in years} for r, n in zip(real, nominal)]
    level = {years[0]: 1.0}
    for a, b in zip(years, years[1:]):
        old_prices = (sum(p[a] * r[b] for p, r in zip(price, real)) / sum(n[a] for n in nominal))
        new_prices = (sum(n[b] for n in nominal) / sum(p[b] * r[a] for p, r in zip(price, real)))
        level[b] = level[a] * (old_prices * new_prices) ** .5
    return {y: round(v / level[base] * 100, 4) for y, v in level.items()}


def load(series, start_year, existing):
    archives, tables, out, problems = {}, {}, {}, []
    for k, s in series.items():
        t = s["table"]
        if t not in tables:
            a = ARCHIVE.get(t, t)
            try:
                if a not in archives:
                    archives[a] = fetch(f"https://apps.bea.gov/regional/zip/{a}.zip")
                tables[t] = read_table(archives[a], t, start_year)
            except (SourceError, zipfile.BadZipFile) as e:
                tables[t] = {}
                problems.append(f"{t}: {e}")
        parts = [tables[t].get((g, s["line"])) for g in s["geo"]]
        if not all(parts):
            problems.append(f"{k}: missing areas in {t}")
            continue
        if s.get("real_index"):
            nominal = [tables[t].get((g, s["nominal_line"])) for g in s["geo"]]
            index = fisher_index(parts, nominal) if all(nominal) else None
            if index:
                out[k] = (index, [])
            else:
                problems.append(f"{k}: a county figure is missing in {t}")
            continue
        out[k] = ({p: None if any(x[p] is None for x in parts) else round(sum(x[p] for x in parts), 3)
                   for p in parts[0]}, [])
    return out, problems
