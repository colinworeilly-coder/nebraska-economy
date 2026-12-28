"""USDA National Agricultural Statistics Service: prices farmers receive (key needed).

Prices are for Nebraska unless a series has "area": "US". USDA ended its state cattle and hog prices
in 2010, so cattle uses the national price.
"""
import json
import os
import urllib.parse

from ..http import NeedsKey, SourceError, fetch

MONTHS = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split()


def parse(rows):
    points = {}
    for r in rows:
        if r["reference_period_desc"] not in MONTHS:
            continue
        p = f'{r["year"]}-{MONTHS.index(r["reference_period_desc"]) + 1:02d}'
        try:
            v = float(r["Value"].replace(",", ""))
        except ValueError:          # (D), (S) and similar
            continue
        if points.get(p, v) != v:
            raise SourceError(f"USDA: two different values for {p}")
        points[p] = v
    return points


def load(series, start_year, existing):
    key = os.environ.get("NASS_API_KEY", "").strip()
    if not key:
        raise NeedsKey("NASS_API_KEY")
    out, problems = {}, []
    for k, s in series.items():
        for desc in s["short_desc"]:
            q = urllib.parse.urlencode({
                "key": key, "short_desc": desc, "source_desc": "SURVEY",
                **({"agg_level_desc": "NATIONAL"} if s.get("area") == "US"
                   else {"agg_level_desc": "STATE", "state_alpha": "NE"}), "freq_desc": "MONTHLY", "domain_desc": "TOTAL",
                "year__GE": start_year, "format": "JSON"})
            try:
                raw = fetch(f"https://quickstats.nass.usda.gov/api/api_GET/?{q}", label=f"USDA ({desc})")
                points = parse(json.loads(raw)["data"])
            except SourceError as e:        # USDA answers 400 when nothing matches
                last = str(e)
                continue
            if points:
                out[k] = (points, [])
                break
            last = "no monthly values"
        else:
            problems.append(f"{k}: {last}")
    return out, problems
