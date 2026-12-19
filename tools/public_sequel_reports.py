"""Import public anime continuation reports (Plan only; no API keys or raw post storage)."""
import datetime as dt
import email.utils
import html
import json
import re
import sys
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RSS = "https://www.intoxianime.com/feed/"
DID = "did:plc:fr3llthxguvlv4e2dzxynyg3"
BLUESKY = "https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed"
MAX_BYTES = 2_000_000
MAX_PAGES = 3
LOOKBACK = dt.timedelta(days=14)


def normalize(value):
    value = unicodedata.normalize("NFKD", str(value or "")).casefold()
    return " ".join(re.sub(r"[^\w]+|_", " ", "".join(
        c for c in value if not unicodedata.combining(c)
    )).split())


def title_index(airings, streams):
    """Match only known, non-adult Plan entries. No fuzzy matching."""
    index = {}
    for media_id, media in airings.get("media", {}).items():
        if not re.fullmatch(r"\d{1,19}", media_id) or media.get("isAdult") is not False:
            continue
        titles = media.get("title", {})
        aliases = [titles.get("english"), titles.get("romaji")]
        aliases.extend(streams.get("status", {}).get(media_id, {}).get("titles", []))
        for alias in aliases:
            key = normalize(alias)
            if len(key) >= 4:
                index.setdefault(key, set()).add(media_id)
            # If a reporter uses the franchise name, allow an explicitly numbered
            # current season as the predecessor of exactly the next season.
            match = re.fullmatch(r"(.+?) (?:season (\d+)|(\d+)(?:st|nd|rd|th)? season|season(\d+))", key)
            if match:
                number = int(next(n for n in match.groups()[1:] if n))
                index.setdefault((match[1], number + 1), set()).add(media_id)
    return index


def resolve(index, title, kind, number):
    key = normalize(title)
    exact = index.get(key, set())
    if kind == "Staffel" and number:
        # Never mistake an announcement of the currently tracked season for its sequel.
        suffix = re.search(r" (?:season ?(\d+)|(\d+)(?:st|nd|rd|th)? season)$", key)
        if suffix and number != int(suffix[1] or suffix[2]) + 1:
            return None
        if not suffix and number > 2:
            exact = set()
        exact = exact | index.get((key, number), set())
    return next(iter(exact)) if len(exact) == 1 else None


def label_for(text):
    """Extract one clear continuation type, favoring a cour over a season."""
    plain = normalize(text)
    for name, kind in [
        ("cour", "Cour"), ("part|parte", "Teil"), ("season|temporada", "Staffel")
    ]:
        match = re.search(
            rf"\b(?:{name})\s+([2-9]|[1-9]\d)\b|\b([2-9]|[1-9]\d)(?:nd|rd|th|a|o)?\s+(?:{name})\b",
            plain,
        )
        if match:
            return kind, int(match[1] or match[2])
    if re.search(r"\b(?:sequel|continuacao)\b", plain):
        return "Fortsetzung", None
    return None


def make_report(index, title, text, source, url, date):
    label = label_for(text)
    if not label:
        return None
    kind, number = label
    media_id = resolve(index, title, kind, number)
    if media_id is None:
        return None
    year = re.search(
        r"\b(?:scheduled|planned|slated|set)\s+(?:for|in)\s+(?:[a-z]+\s+)?(20\d{2})\b"
        r"|\b(?:previst[ao]|programad[ao])\s+para\s+(20\d{2})\b",
        normalize(text),
    )
    label = kind + (f" {number}" if number else "")
    if year:
        label += " · " + (year[1] or year[2])
    return media_id, {
        "source": source, "reportedAt": date.isoformat(), "url": url,
        "title": f"{label} laut {source} (noch nicht offiziell bestätigt)",
    }


def rss_reports(data, index, today):
    root = ET.fromstring(data)
    if root.tag != "rss" or root.find("channel") is None:
        raise ValueError("Invalid RSS response")
    items = root.findall("./channel/item")
    if not items:
        raise ValueError("RSS returned no articles")
    results = []
    for item in items:
        headline = html.unescape(item.findtext("title", ""))
        url = item.findtext("link", "").strip()
        address = urllib.parse.urlsplit(url)
        if address.scheme != "https" or address.netloc not in ("www.intoxianime.com", "intoxianime.com"):
            continue
        if not re.match(r"^/20\d{2}/\d{2}/[^/]+/?$", address.path):
            continue
        try:
            date = email.utils.parsedate_to_datetime(item.findtext("pubDate", "")).date()
        except (ValueError, TypeError):
            continue
        if not today - LOOKBACK <= date <= today:
            continue
        headline = re.sub(r"^\s*\[(?:rumor|leak)\]\s*", "", headline, flags=re.I)
        # WordPress uses an en/em dash between the actual title and headline.
        for divider in re.finditer(r"\s+[–—-]\s+", headline):
            title = headline[:divider.start()].strip()
            text = headline[divider.end():].strip()
            plain = normalize(text)
            if not re.search(r"\banime\b", plain):
                continue
            if re.search(r"\b(?:nao|negad[ao]|cancelad[ao]|fals[ao]|sem continuacao)\b", plain):
                continue
            if not re.search(
                r"\b(?:anuncio|anunciad[ao]|confirmad[ao]|em (?:producao|desenvolvimento)|"
                r"vai ganhar|ganhara|tera|ganha (?:uma |nova )?(?:[2-9]|[1-9]\d))\b",
                plain,
            ):
                continue
            # Not previews/promotions for an already-known continuation.
            if re.search(r"\b(?:trailer|teaser|visual|poster|pv|episodio|dublagem|entrevista)\b", plain):
                continue
            result = make_report(index, title, text, "IntoxiAnime", url, date)
            if result:
                results.append(result)
                break
    return results


def bluesky_reports(data, index, today):
    feed = data.get("feed")
    if not isinstance(feed, list):
        raise ValueError("Invalid Bluesky feed response")
    results = []
    for entry in feed:
        if entry.get("reason") or entry.get("reply"):
            continue
        post = entry.get("post", {})
        author = post.get("author", {})
        record = post.get("record", {})
        if author.get("did") != DID or record.get("$type") != "app.bsky.feed.post" or record.get("reply"):
            continue
        labels = post.get("labels", []) + author.get("labels", []) + record.get("labels", {}).get("values", [])
        if any(label.get("val") in {"porn", "sexual", "nudity", "graphic-media", "adult", "!hide", "!warn"} for label in labels):
            continue
        prefix = f"at://{DID}/app.bsky.feed.post/"
        uri = post.get("uri", "")
        if not uri.startswith(prefix):
            continue
        rkey = uri[len(prefix):]
        if not re.fullmatch(r"[a-z0-9]{13}", rkey):
            continue
        try:
            timestamp = dt.datetime.fromisoformat(record.get("createdAt", "").replace("Z", "+00:00"))
            date = timestamp.date()
        except (ValueError, TypeError):
            continue
        if not today - LOOKBACK <= date <= today:
            continue
        # The reporter's first sentence is the news; later synopsis/staff
        # paragraphs can mention previous seasons or unrelated titles.
        headline = re.split(r"[!\n]", record.get("text", ""), maxsplit=1)[0].strip()
        match = re.match(r'^\s*["“「『]([^"”」』\n]+)["”」』]\s*(.+)$', headline)
        if not match:
            continue
        title, text = match.groups()
        plain = normalize(text)
        if not re.search(r"\banime\b", plain):
            continue
        if re.search(r"\b(?:not|no|denied|fake|cancelled|canceled|might|maybe|could|trailer|teaser|visual|poster|episode)\b", plain):
            continue
        if not re.search(
            r"\b(?:confirmed|announced|greenlit|in (?:production|development)|"
            r"will (?:receive|get|be receiving|be getting)|getting|receiving|scheduled for)\b",
            plain,
        ):
            continue
        result = make_report(index, title, text, "Manga Mogura",
                             f"https://bsky.app/profile/{DID}/post/{rkey}", date)
        if result:
            results.append(result)
    return results


def fetch_bytes(url):
    request = urllib.request.Request(url, headers={
        "User-Agent": "Anime-Schedule sequel report reader/1.0 (public news feeds)",
        "Accept": "application/rss+xml, application/xml, application/json",
    })
    with urllib.request.urlopen(request, timeout=20) as response:
        data = response.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("Feed response exceeded size limit")
    return data


def collect_bluesky(index, today, fetch=fetch_bytes):
    results = []
    cursor = None
    for _ in range(MAX_PAGES):
        params = {"actor": DID, "limit": 100, "filter": "posts_no_replies"}
        if cursor:
            params["cursor"] = cursor
        data = json.loads(fetch(BLUESKY + "?" + urllib.parse.urlencode(params)))
        if not data.get("feed") and cursor is None:
            raise ValueError("Bluesky returned no posts")
        results.extend(bluesky_reports(data, index, today))
        cursor = data.get("cursor")
        if not cursor:
            return results
        # Author feed is reverse chronological. Once the oldest indexed
        # item is past the lookback window, no more pages are needed.
        dates = [entry.get("post", {}).get("indexedAt", "")[:10] for entry in data["feed"]]
        if dates and all(dates) and min(dates) < (today - LOOKBACK).isoformat():
            return results
    # Polling the recent feed overlaps runs; a bounded catch-up still returns
    # all safely classified reports from the fetched pages.
    return results


def merge_reports(state, candidates):
    result = {**state, "reports": dict(state.get("reports", {}))}
    for media_id, report in sorted(candidates, key=lambda x: (x[1]["reportedAt"], x[1]["source"], x[1]["url"])):
        previous = result["reports"].get(media_id)
        # Keep manually curated and same-day reports, and never replace a
        # newer report with old feed content.
        if previous is not None and (not previous.get("reportedAt") or previous["reportedAt"] >= report["reportedAt"]):
            continue
        result["reports"][media_id] = report
    return result


def import_reports(state, index, today, fetch=fetch_bytes):
    candidates = []
    failures = []
    for source, collect in [
        ("IntoxiAnime", lambda: rss_reports(fetch(RSS), index, today)),
        ("Manga Mogura", lambda: collect_bluesky(index, today, fetch)),
    ]:
        try:
            found = collect()
            candidates.extend(found)
            print(f"{source}: {len(found)} matching continuation report(s)")
        except Exception as error:
            # Do not log full feed bodies or article text.
            failures.append(source)
            detail = f"HTTP {error.code}" if isinstance(error, urllib.error.HTTPError) else type(error).__name__
            print(f"::error::{source} feed unavailable ({detail})", file=sys.stderr)
    return merge_reports(state, candidates), failures


def main():
    before = json.loads((ROOT / "sequel-reports.json").read_text(encoding="utf-8"))
    index = title_index(
        json.loads((ROOT / "airings.json").read_text(encoding="utf-8")),
        json.loads((ROOT / "streams-de.json").read_text(encoding="utf-8")),
    )
    if not index:
        raise ValueError("No current Plan titles")
    after, failures = import_reports(before, index, dt.datetime.now(dt.timezone.utc).date())
    if after != before and "--dry-run" not in sys.argv:
        (ROOT / "sequel-reports.json").write_text(json.dumps(after, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{'Would retain' if '--dry-run' in sys.argv else 'Saved'} {len(after['reports'])} total report(s)")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
