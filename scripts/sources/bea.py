"""Bureau of Economic Analysis: GDP, personal income, farm income (bulk files, no key).

BEA no longer publishes metro totals, so metro figures are sums of county figures. Only
current-dollar amounts and population are summed: chained-dollar real GDP does not add up.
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
        out[k] = ({p: None if any(x[p] is None for x in parts) else round(sum(x[p] for x in parts), 3)
                   for p in parts[0]}, [])
    return out, problems
