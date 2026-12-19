import datetime as dt
import json
import sys
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from xml.sax.saxutils import escape

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import public_sequel_reports as reports

TODAY = dt.date(2026, 12, 19)
INDEX = reports.title_index(
    {"media": {
        "1": {"isAdult": False, "title": {"english": "Firefly Wedding", "romaji": "Hotaru no Yomeiri"}},
        "2": {"isAdult": False, "title": {"english": "A Tale of the Secret Saint"}},
        "3": {"isAdult": False, "title": {"english": "Example Anime Season 2"}},
        "4": {"isAdult": False, "title": {"english": "Ambiguous Show"}},
        "5": {"isAdult": False, "title": {"english": "Ambiguous Show"}},
        "6": {"isAdult": True, "title": {"english": "Excluded Show"}},
    }},
    {"status": {"2": {"titles": ["Daiseijo"]}, "6": {"titles": ["Excluded Show"]}}},
)
RSS_URL = "https://www.intoxianime.com/2026/12/example/"


def rss(*headlines, date="Mon, 14 Dec 2026 10:00:00 +0000", url=RSS_URL):
    items = "".join(
        f"<item><title><![CDATA[{title}]]></title><link>{escape(url)}</link><pubDate>{date}</pubDate></item>"
        for title in headlines
    )
    return f"<rss version='2.0'><channel>{items}</channel></rss>".encode()


def post(text, did=reports.DID, **extra):
    return {"post": {
        "author": {"did": did},
        "uri": f"at://{did}/app.bsky.feed.post/3lzts5447522b",
        "indexedAt": "2026-12-19T10:00:00Z",
        "record": {"$type": "app.bsky.feed.post", "text": text, "createdAt": "2026-12-19T10:00:00Z"},
        **extra,
    }}


class PublicReportsTest(unittest.TestCase):
    def test_portuguese_rumor(self):
        found = reports.rss_reports(rss("[Rumor]Firefly Wedding – Anime pode ter anuncio de 2º temporada"), INDEX, TODAY)
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0][0], "1")
        self.assertEqual(found[0][1], {
            "source": "IntoxiAnime", "reportedAt": "2026-12-14", "url": RSS_URL,
            "title": "Staffel 2 laut IntoxiAnime (noch nicht offiziell bestätigt)",
        })

    def test_rss_skips_unrelated_denied_promo_ambiguous_and_adult(self):
        found = reports.rss_reports(rss(
            "Firefly – Anime tem anúncio de 2ª temporada",
            "Firefly Wedding – Mangá tem anúncio de 2ª temporada",
            "Firefly Wedding – Anime não terá 2ª temporada",
            "Firefly Wedding – Anime trailer da 2ª temporada anunciado",
            "Ambiguous Show – Anime tem anúncio de 2ª temporada",
            "Excluded Show – Anime tem anúncio de 2ª temporada",
            "Example Anime Season 2 – Anime tem anúncio de 2ª temporada",
        ), INDEX, TODAY)
        self.assertEqual(found, [])
        self.assertEqual(reports.rss_reports(rss("Firefly Wedding – Anime tem anúncio de 2ª temporada",
                                               url="https://other.example/2026/12/story/"), INDEX, TODAY), [])
        self.assertEqual(reports.rss_reports(rss("Firefly Wedding – Anime tem anúncio de 2ª temporada",
                                               date="Mon, 16 Nov 2026 10:00:00 +0000"), INDEX, TODAY), [])
        with self.assertRaises(ValueError):
            reports.rss_reports(b"<html/>", INDEX, TODAY)

    def test_bluesky_matches_cour_and_next_season(self):
        found = reports.bluesky_reports({"feed": [
            post('"Daiseijo" TV ANIME COUR 2 CONFIRMED, scheduled for 2027!'),
            post('"Example Anime" TV ANIME SEASON 3 OFFICIALLY ANNOUNCED!'),
        ]}, INDEX, TODAY)
        self.assertEqual([x[0] for x in found], ["2", "3"])
        self.assertIn("Cour 2 · 2027", found[0][1]["title"])
        self.assertIn("Staffel 3", found[1][1]["title"])
        self.assertEqual(found[0][1]["source"], "Manga Mogura")
        self.assertEqual(found[0][1]["url"], f"https://bsky.app/profile/{reports.DID}/post/3lzts5447522b")

    def test_bluesky_skips_non_sequels_reposts_wrong_author_adult_and_promo(self):
        official = '"Firefly Wedding" TV ANIME SEASON 2 ANNOUNCED!'
        found = reports.bluesky_reports({"feed": [
            post('"Firefly Wedding" MANGA SEQUEL ANNOUNCED!'),
            post('"Firefly Wedding" ANIME SEASON 2 TRAILER ANNOUNCED!'),
            post('"Firefly Wedding" ANIME SEASON 2 NOT CONFIRMED!'),
            post('"Firefly Wedding" ANIME SEASON 3 ANNOUNCED!'),
            post('"Firefly Wedding" ANIME ADAPTATION ANNOUNCED!'),
            post('"Example Anime Season 2" ANIME SEASON 2 ANNOUNCED!'),
            post('"Ambiguous Show" ANIME SEASON 2 ANNOUNCED!'),
            post('"Excluded Show" ANIME SEASON 2 ANNOUNCED!'),
            post(official, did="did:plc:someoneelse"),
            post(official, labels=[{"val": "porn"}]),
            {**post(official), "reason": {"$type": "app.bsky.feed.defs#reasonRepost"}},
            {**post(official), "reply": {"root": {}}},
        ]}, INDEX, TODAY)
        self.assertEqual(found, [])

    def test_pagination_and_independent_source_failure(self):
        calls = []

        def fetch(url):
            calls.append(url)
            if url == reports.RSS:
                raise TimeoutError()
            query = parse_qs(urlsplit(url).query)
            self.assertEqual(query["actor"], [reports.DID])
            self.assertEqual(query["filter"], ["posts_no_replies"])
            if "cursor" not in query:
                return json.dumps({"feed": [post("Unrelated news")], "cursor": "next"}).encode()
            self.assertEqual(query["cursor"], ["next"])
            return json.dumps({"feed": [post('"Daiseijo" ANIME PART 2 ANNOUNCED!')]}).encode()

        before = {"reports": {"1": {"title": "Manual report"}}}
        after, failures = reports.import_reports(before, INDEX, TODAY, fetch)
        self.assertEqual(failures, ["IntoxiAnime"])
        self.assertEqual(len(calls), 3)
        self.assertEqual(after["reports"]["1"], before["reports"]["1"])
        self.assertEqual(after["reports"]["2"]["source"], "Manga Mogura")
        self.assertEqual(list(before["reports"]), ["1"])

    def test_merge_idempotent_and_preserves_newer_manual_data(self):
        found = reports.rss_reports(rss("Firefly Wedding – Anime tem anúncio de 2ª temporada"), INDEX, TODAY)
        state = {"reports": {"1": {"title": "Newer", "reportedAt": "2026-12-16"}, "9": {"title": "Manual"}}}
        self.assertEqual(reports.merge_reports(state, found), state)
        result = reports.merge_reports({"reports": {}}, found)
        self.assertEqual(reports.merge_reports(result, found), result)


if __name__ == "__main__":
    unittest.main()
