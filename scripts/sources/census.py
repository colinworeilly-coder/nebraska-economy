"""Census Bureau: housing units authorized by building permits (one file per month, no key).

The monthly files are figures as first published. Months already saved are not downloaded again,
except the latest three in case a file is reissued.
"""
import csv
import datetime
import io

from ..http import SourceError, fetch

BASE = "https://www2.census.gov/econ/bps/"


def url(geo, year, month):
    ym = f"{year % 100:02d}{month:02d}"
    if geo == "state":
        return f"{BASE}State/st{ym}c.txt"
    if year >= 2024:
        return f"{BASE}CBSA%20(beginning%20Jan%202024)/cbsa{ym}c.txt"
    return f"{BASE}Metro%20(ending%202023)/ma{ym}c.txt"


def parse(text, geo):
    """Return {place: {"single": units, "multi": units}}."""
    place = 1 if geo == "state" else 2
    out = {}
    for r in csv.reader(io.StringIO(text)):
        if len(r) >= 17 and r[0].strip().isdigit():
            u = [int(r[i]) for i in (6, 9, 12, 15)]
            out[r[place].strip()] = {"single": u[0], "multi": sum(u[1:])}
    return out


def load(series, start_year, existing):
    today = datetime.date.today()
    months = [(y, m) for y in range(start_year, today.year + 1) for m in range(1, 13)
              if (y, m) < (today.year, today.month)]
    out, problems = {k: ({}, []) for k in series}, []
    for geo in sorted({s["geo"] for s in series.values()}):
        mine = {k: s for k, s in series.items() if s["geo"] == geo}
        for y, m in months:
            p = f"{y}-{m:02d}"
            if (y, m) not in months[-3:] and all(p in existing.get(k, {}) for k in mine):
                continue
            raw = fetch(url(geo, y, m), missing_ok=True)
            if raw is None:
                if (y, m) not in months[-3:]:       # recent months may simply not be out yet
                    problems.append(f"census {geo}: no file for {p}")
                continue
            rows = parse(raw.decode("latin-1"), geo)
            for k, s in mine.items():
                if s["place"] in rows:
                    out[k][0][p] = rows[s["place"]][s["units"]]
                else:
                    problems.append(f"{k}: not in the Census file for {p}")
    if not any(v[0] for v in out.values()):
        raise SourceError("Census: " + (problems[0] if problems else "no monthly files found"))
    return {k: v for k, v in out.items() if v[0]}, problems
