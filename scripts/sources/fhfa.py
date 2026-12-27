"""Federal Housing Finance Agency: all-transactions house price index (no key).

This version exists for every metro, state and the U.S., so areas are comparable. It is not
seasonally adjusted.
"""
import csv
import io

from ..http import fetch

URL = "https://www.fhfa.gov/hpi/download/monthly/hpi_master.csv"


def load(series, start_year, existing):
    want = {s["place"]: k for k, s in series.items()}
    out = {k: ({}, []) for k in series}
    for r in csv.DictReader(io.StringIO(fetch(URL).decode("utf-8-sig"))):
        if (r["hpi_type"], r["hpi_flavor"], r["frequency"]) != ("traditional", "all-transactions", "quarterly"):
            continue
        if r["place_id"] in want and int(r["yr"]) >= start_year:
            try:
                out[want[r["place_id"]]][0][f'{r["yr"]}-Q{r["period"]}'] = float(r["index_nsa"])
            except ValueError:
                pass
    problems = [f"{k}: not found in the FHFA file" for k, v in out.items() if not v[0]]
    return {k: v for k, v in out.items() if v[0]}, problems
