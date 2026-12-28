# Nebraska Economy Dashboard

A web page of current economic figures for the Omaha metro and Nebraska, compared with the United
States and with nearby areas. It updates itself each weekday from the federal agencies that produce
the figures.

## One-time setup

1. **Settings → Pages → Source:** choose **GitHub Actions**.
2. **Settings → Secrets and variables → Actions → New repository secret**, twice:
   - `BLS_API_KEY`: free from https://data.bls.gov/registrationEngine/ (jobs, unemployment, industries)
   - `NASS_API_KEY`: free from https://quickstats.nass.usda.gov/api (crop and cattle prices)
3. **Actions → Update dashboard → Run workflow.**

Until a key is added, its charts say "Awaiting data" and everything else works.

## Upkeep

- **Yearly:** renew the BLS key when BLS emails you, and replace the secret if the key changes.
- **If GitHub emails you that a run failed:** open the run and read "Download figures". The page keeps
  showing the last good figures and says which source is behind. A later run often fixes it.
- **"Possibly discontinued":** a series has had no new figure for a long time (6 months if monthly). Check the
  agency's site, and replace the series in `config/series.json` if it has ended.
- **"Held back":** the newest figure moved unusually far, so it was not saved. If the agency's own site
  shows the same figure, run the workflow by hand with the "Save figures that were held back" box ticked.

## Changing it

| To change | Edit |
|---|---|
| Title, subtitle, colors | `config/site.json` |
| Series, source codes, peer areas, industry names | `config/series.json` |
| Which charts appear, and their wording | `js/app.js` |

Link to one view with `?view=omaha` or `?view=ne`, adding `&years=5`, `10` or `99`. To embed it:

    <iframe src="https://colinworeilly-coder.github.io/nebraska-economy/?view=ne" width="100%" height="1200" style="border:0" title="Nebraska economy"></iframe>

To run it on your own computer (Python 3.10 or later):

    python -m scripts.update          # download figures
    python -m http.server             # then open http://localhost:8000
    python -m unittest tests.test_update && node --test tests/calc.test.mjs

## Sources and definitions

| Figures | Source | Notes |
|---|---|---|
| Unemployment | BLS | Omaha and peer metros are not seasonally adjusted, so they are compared with the unadjusted U.S. rate. States use adjusted rates. |
| Jobs | BLS | Totals are seasonally adjusted. Industries are not. |
| GDP | BEA | States: quarterly, chained 2017 dollars. Metros: annual, **estimated** from counties (see below). |
| Income per person | BEA | Current dollars. |
| Farm income | BEA table SAINC4, line 12 | Current dollars. |
| House prices | FHFA all-transactions index | Includes refinancing appraisals. Not seasonally adjusted. |
| Building permits | Census Bureau | Sum of 12 monthly files, as first published. Later revisions are not included. |
| Farm prices | USDA NASS | Average price received by farmers, current dollars. Corn and soybeans are for Nebraska. Cattle is for the U.S., because USDA ended state cattle prices in 2010. |

**Metro areas** follow the 2023 federal definitions. BEA no longer publishes metro totals, so metro
income and population here are sums of BEA county figures.

**Metro real GDP growth is an estimate.** Chained-dollar GDP is not additive, so county real GDP is
combined with a chained Fisher index, using each county's own implied prices. Applied to every county in
Nebraska, Iowa, Kansas, Missouri and South Dakota for 2010-2025, the method matches BEA's official state
growth to within 0.05 percentage points each year. A statewide deflator was not used because Nebraska's
reflects farm prices that matter little in Omaha.

FRED is deliberately not used: its terms restrict storing and republishing its data.

This product uses the NASS API but is not endorsed or certified by NASS.
