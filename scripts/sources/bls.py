"""Bureau of Labor Statistics: jobs and unemployment.

With BLS_API_KEY the v2 API is used. Without it the v1 API is tried, but its small daily
quota is counted per internet address, so on shared machines it is often used up already.
"""
import datetime
import json
import os

from ..http import NeedsKey, SourceError, fetch


def parse(payload):
    """Return {code: ({period: value or None}, [preliminary periods])}."""
    out = {}
    for s in payload["Results"]["series"]:
        points, prelim = {}, []
        for x in s["data"]:
            if not ("M01" <= x["period"] <= "M12"):
                continue
            period = f'{x["year"]}-{x["period"][1:]}'
            try:
                points[period] = float(x["value"].replace(",", ""))
            except ValueError:      # "-" marks a month that was never published
                points[period] = None
                continue
            if any(f.get("code") == "P" for f in x.get("footnotes", [])):
                prelim.append(period)
        out[s["seriesID"]] = (points, prelim)
    return out


def combine(parts):
    """Add several series, using only months that every one of them has."""
    months = set.intersection(*(set(p) for p, _ in parts))
    points = {m: None if any(p[m] is None for p, _ in parts)
              else round(sum(p[m] for p, _ in parts), 3) for m in months}
    return points, sorted({m for _, pre in parts for m in pre if m in months})


def load(series, start_year, existing):
    key = os.environ.get("BLS_API_KEY", "").strip()
    year = datetime.date.today().year
    size, span, version = (50, 20, "v2") if key else (25, 10, "v1")
    codes = {k: [v["code"]] if isinstance(v["code"], str) else v["code"] for k, v in series.items()}
    ids = sorted({c for cs in codes.values() for c in cs})
    got = {}
    for i in range(0, len(ids), size):
        body = {"seriesid": ids[i:i + size], "endyear": str(year),
                "startyear": str(max(start_year, year - span + 1))}
        if key:
            body["registrationkey"] = key
        payload = json.loads(fetch(f"https://api.bls.gov/publicAPI/{version}/timeseries/data/",
                                   json.dumps(body).encode(), {"Content-Type": "application/json"}))
        if payload.get("status") != "REQUEST_SUCCEEDED":
            message = "; ".join(payload.get("message", [])) or "request refused"
            if not key and "threshold" in message:
                raise NeedsKey("BLS_API_KEY")
            raise SourceError(f"BLS: {message.replace(key, '***') if key else message}")
        got.update(parse(payload))
    out, problems = {}, []
    for k, cs in codes.items():
        if all(got.get(c, ({}, []))[0] for c in cs):
            out[k] = combine([got[c] for c in cs])
        else:
            problems.append(f"{k}: BLS returned no data for {', '.join(cs)}")
    return out, problems
