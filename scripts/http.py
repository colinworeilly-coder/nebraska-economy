"""Small download helper shared by the sources."""
import time
import urllib.error
import urllib.request


class SourceError(Exception):
    """A source could not supply usable data."""


class NeedsKey(Exception):
    """The source needs an API key that has not been set."""


def fetch(url, data=None, headers=None, tries=3, missing_ok=False, label=None):
    """Return the body as bytes. `label` replaces the URL in errors when it holds a key."""
    shown = label or url
    for attempt in range(tries):
        try:
            req = urllib.request.Request(
                url, data, {"User-Agent": "nebraska-economy-dashboard", **(headers or {})})
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404 and missing_ok:
                return None
            err = f"HTTP {e.code} from {shown}"
            if e.code < 500 and e.code != 429:
                break
        except OSError as e:
            err = f"{type(e).__name__} from {shown}"
        if attempt < tries - 1:
            time.sleep(3 * (attempt + 1))
    raise SourceError(err)
