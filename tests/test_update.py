import io
import json
import os
import pathlib
import tempfile
import unittest
import zipfile
from unittest import mock

from scripts import update
from scripts.http import NeedsKey, SourceError
from scripts.sources import bea, bls, census, nass

CONFIG = {"start_year": 2010, "series": {"a": {"source": "bls", "check": "rate"}, "b": {"source": "bea", "check": "none"}}}


class Parsing(unittest.TestCase):
    def test_bls_shutdown_gap_and_preliminary(self):
        data = [{"year": "2025", "period": "M11", "value": "3.0", "footnotes": [{"code": "P"}]},
                {"year": "2025", "period": "M10", "value": "-", "footnotes": [{"code": "X"}]},
                {"year": "2025", "period": "M13", "value": "9", "footnotes": [{}]}]
        got = bls.parse({"Results": {"series": [{"seriesID": "X", "data": data}]}})
        self.assertEqual(got["X"], ({"2025-11": 3.0, "2025-10": None}, ["2025-11"]))

    def test_bls_sum_needs_every_part(self):
        got = bls.combine([({"2025-01": 1.0, "2025-02": 2.0}, []), ({"2025-01": 3.0}, ["2025-01"])])
        self.assertEqual(got, ({"2025-01": 4.0}, ["2025-01"]))

    def test_bls_quota_without_key_asks_for_key(self):
        reply = json.dumps({"status": "REQUEST_NOT_PROCESSED", "message": ["daily threshold reached"], "Results": {}}).encode()
        with mock.patch.object(bls, "fetch", return_value=reply), mock.patch.dict(os.environ, {"BLS_API_KEY": ""}):
            self.assertRaises(NeedsKey, bls.load, {"a": {"code": "X"}}, 2010, {})

    def test_bls_error_hides_key(self):
        reply = json.dumps({"status": "REQUEST_NOT_PROCESSED", "message": ["key:s3cret is invalid"]}).encode()
        with mock.patch.object(bls, "fetch", return_value=reply), mock.patch.dict(os.environ, {"BLS_API_KEY": "s3cret"}):
            with self.assertRaises(SourceError) as e:
                bls.load({"a": {"code": "X"}}, 2010, {})
        self.assertNotIn("s3cret", str(e.exception))

    def test_bea_table(self):
        raw = io.BytesIO()
        with zipfile.ZipFile(raw, "w") as z:
            z.writestr("T1__ALL_AREAS_2005_2026.csv", 'GeoFIPS,GeoName,Region,TableName,LineCode,X,D,U,2005:Q1,2026:Q1,2026:Q2\n'
                       ' "31000",Nebraska,4,T1,1,...,d,u,1,(D),"5"\n"Note"\n')
        self.assertEqual(bea.read_table(raw.getvalue(), "T1", 2010), {("31000", "1"): {"2026-Q1": None, "2026-Q2": 5.0}})

    def test_fisher_index(self):
        # One county: just its real growth. Two: between the old-price and new-price answers.
        one = bea.fisher_index([{"2017": 50.0, "2018": 55.0}], [{"2017": 60.0, "2018": 70.0}])
        self.assertAlmostEqual(one["2018"], 110)
        two = bea.fisher_index([{"2017": 10.0, "2018": 20.0}, {"2017": 10.0, "2018": 10.0}],
                               [{"2017": 10.0, "2018": 10.0}, {"2017": 10.0, "2018": 10.0}])
        self.assertAlmostEqual(two["2018"], (1.5 * (20 / 15)) ** .5 * 100, places=3)
        self.assertIsNone(bea.fisher_index([{"2017": 1.0, "2018": None}], [{"2017": 1.0, "2018": 1.0}]))

    def test_census_row(self):
        row = "202611,31,2,4,Nebraska,330,330,99625,2,4,710,0,0,0,5,291,32762,235,235,70728,1,2,460"
        self.assertEqual(census.parse("Survey,FIPS\n \n" + row, "state"), {"31": {"single": 330, "multi": 295}})

    def test_nass_skips_withheld_and_annual(self):
        r = lambda p, v: {"year": 2026, "reference_period_desc": p, "Value": v}
        self.assertEqual(nass.parse([r("JAN", "4.05"), r("FEB", "(D)"), r("MARKETING YEAR", "4")]), {"2026-01": 4.05})


class Checks(unittest.TestCase):
    def test_merge_revises_withdraws_and_keeps(self):
        self.assertEqual(update.merge({"1": 1, "2": 2, "3": 3}, {"2": 5, "3": None}), {"1": 1, "2": 5})

    def test_implausible(self):
        self.assertIsNone(update.implausible({"2025-01": 3}, {"2025-01": 3, "2025-02": 3.2}, "rate"))
        self.assertIn("moved", update.implausible({"2025-01": 3}, {"2025-01": 3, "2025-02": 32}, "rate"))
        self.assertIn("went back", update.implausible({"2025-02": 3}, {"2025-01": 3}, "rate"))


    def test_stale(self):
        for period, old in (("2010-12", True), ("2026-10", False), ("2026-Q3", False), ("2025-Q4", True),
                            ("2025", False), ("2023", True)):
            self.assertEqual(update.stale(period, "2026-12-28"), old, period)


class Running(unittest.TestCase):
    def go(self, bls_load, bea_load, **kw):
        fake = {"bls": mock.Mock(load=bls_load), "bea": mock.Mock(load=bea_load)}
        with mock.patch.dict(update.SOURCES, fake), mock.patch("builtins.print"):
            return update.run(["bls", "bea"], CONFIG, self.dir, today="2025-06-01", **kw)

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = pathlib.Path(tmp.name)
        self.good = mock.Mock(return_value=({"a": ({"2025-01": 3.0}, [])}, []))
        self.other = mock.Mock(return_value=({"b": ({"2025": 1.0}, [])}, []))

    def saved(self, name="bls"):
        return json.loads((self.dir / f"{name}.json").read_text())

    def test_failure_keeps_old_figures_and_other_sources_run(self):
        self.assertFalse(self.go(self.good, self.other))
        newer = mock.Mock(return_value=({"b": ({"2026": 2.0}, [])}, []))
        self.assertTrue(self.go(mock.Mock(side_effect=SourceError("down")), newer))
        self.assertEqual(self.saved()["a"]["points"], {"2025-01": 3.0})
        self.assertEqual(self.saved("bea")["b"]["points"], {"2025": 1.0, "2026": 2.0})

    def test_jump_is_held_until_accepted(self):
        self.go(self.good, self.other)
        jump = mock.Mock(return_value=({"a": ({"2025-02": 30.0}, [])}, []))
        self.assertTrue(self.go(jump, self.other))
        self.assertNotIn("2025-02", self.saved()["a"]["points"])
        self.assertFalse(self.go(jump, self.other, accept=True))
        self.assertIn("2025-02", self.saved()["a"]["points"])

    def test_missing_key_is_a_failure_only_once_data_exists(self):
        need = mock.Mock(side_effect=NeedsKey("BLS_API_KEY"))
        self.assertFalse(self.go(need, self.other))
        self.go(self.good, self.other)
        self.assertTrue(self.go(need, self.other))


if __name__ == "__main__":
    unittest.main()
