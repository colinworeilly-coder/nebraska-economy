"""Download the latest figures, check them, and save them in data/.

    python -m scripts.update                 every source
    python -m scripts.update bea fhfa        only these
    python -m scripts.update --accept-jumps  save figures the size check would hold back

Exits 1 if anything failed. Figures already saved are kept whenever new ones fail.
"""
import argparse
import datetime
import json
import pathlib
import sys

from .http import NeedsKey
from .sources import bea, bls, census, fhfa, nass

ROOT = pathlib.Path(__file__).resolve().parent.parent
SOURCES = {"bls": bls, "bea": bea, "fhfa": fhfa, "census": census, "nass": nass}
# Largest believable move in the newest period: percentage points for "rate", else a share.
LIMITS = {"rate": 4, "jobs": .10, "sector": .25, "gdp": .10, "income": .10,
          "annual": .25, "hpi": .10, "price": .40}


def merge(old, new):
    """New values win, None withdraws a period, and periods missing from `new` are kept."""
    out = {**old, **new}
    return {p: out[p] for p in sorted(out) if out[p] is not None}


def implausible(old, merged, check):
    """Say why the newest figure looks wrong, or return None."""
    if not merged:
        return "no values"
    last = max(merged)
    if old and last < max(old):
        return f"newest period went back from {max(old)} to {last}"
    if check == "none" or len(merged) < 2 or old.get(last) == merged[last]:
        return None
    a, b = (merged[p] for p in sorted(merged)[-2:])
    move = abs(b - a) if check == "rate" else abs(b / a - 1) if a else 0
    return f"{last} moved from {a} to {b}" if move > LIMITS[check] else None


def stale(period, today):
    """True if a series has gone so long without a new figure that it may have been discontinued."""
    year, rest = int(period[:4]), period[5:]
    month, allowed = (12, 24) if not rest else (int(rest[1]) * 3, 9) if rest[0] == "Q" else (int(rest), 6)
    return (int(today[:4]) - year) * 12 + int(today[5:7]) - month > allowed


def read(path, default):
    return json.loads(path.read_text()) if path.exists() else default


def dump(path, value):
    path.write_text(json.dumps(value, indent=0, separators=(",", ":")) + "\n")


def run(names, config, data_dir, accept=False, today=None):
    today = today or datetime.date.today().isoformat()
    status = read(data_dir / "status.json", {"sources": {}})
    failed = False
    for name in names:
        series = {k: s for k, s in config["series"].items() if s["source"] == name}
        path = data_dir / f"{name}.json"
        saved = {k: v for k, v in read(path, {}).items() if k in series}
        entry = status["sources"].setdefault(name, {})
        entry["checked"] = today
        try:
            got, problems = SOURCES[name].load(series, config["start_year"],
                                               {k: v["points"] for k, v in saved.items()})
        except NeedsKey as e:
            # Never set up is a to-do; a key that has stopped working is a failure.
            entry.update(state="failed" if saved else "needs_key", problems=[f"Set the {e} secret"])
            failed = failed or bool(saved)
            print(f"{name}: waiting for {e}")
            continue
        except Exception as e:      # one broken source must not stop the others
            entry.update(state="failed", problems=[f"{type(e).__name__}: {e}"])
            failed = True
            print(f"{name}: FAILED {e}")
            continue
        problems = list(problems)
        for k, (points, prelim) in got.items():
            old = saved.get(k, {}).get("points", {})
            merged = merge(old, points)
            why = implausible(old, merged, series[k]["check"])
            if why and not (accept and merged):
                problems.append(f"{k}: held back, {why}")
                continue
            saved[k] = {"points": merged, "preliminary": [p for p in prelim if p in merged][-3:]}
        problems += [f"{k}: nothing newer than {max(saved[k]['points'])}, possibly discontinued"
                     for k in got if k in saved and stale(max(saved[k]["points"]), today)]
        if saved != read(path, {}):
            dump(path, saved)
            entry["changed"] = today
        entry.update(state="failed" if problems else "ok", problems=problems)
        if not problems:
            entry["succeeded"] = today
        failed = failed or bool(problems)
        print(f"{name}: {len(got)}/{len(series)} series, {len(problems)} problems")
        for p in problems:
            print("  -", p)
    status["checked"] = today
    dump(data_dir / "status.json", status)
    return failed


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("sources", nargs="*", metavar="source", help=" ".join(SOURCES))
    ap.add_argument("--accept-jumps", action="store_true")
    args = ap.parse_args()
    if set(args.sources) - set(SOURCES):
        ap.error("unknown source")
    config = json.loads((ROOT / "config/series.json").read_text())
    sys.exit(run(args.sources or list(SOURCES), config, ROOT / "data", args.accept_jumps))
