from email.message import Message
from io import BytesIO
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from x_link_preview import NoRedirects, public_card_url, read_link_card


THEME = "https://plunode.net/en/t/theme%3Aexample?krev=28"
VIDEO = "https://www.youtube.com/watch?v=abcdefghijk"


def html_response(content):
    response = BytesIO(content.encode())
    response.headers = Message()
    response.headers["Content-Type"] = "text/html; charset=utf-8"
    return response


class XLinkPreviewTest(unittest.TestCase):
    def test_only_public_post_links_are_accepted(self):
        for url in (THEME, VIDEO, "https://graph-beta.isinxnisi.com/t/theme%3Asample?krev=7", "https://plunode.net/"):
            self.assertIsNotNone(public_card_url(url))
        with patch("x_link_preview.build_opener") as opener:
            for url in ("http://plunode.net/", "https://plunode.net:443/", "https://plunode.net.evil.invalid/",
                        "https://public@plunode.net/", "https://plunode.net/api/member",
                        THEME + "&extra=1", "https://www.youtube.com/redirect?q=http://localhost/"):
                self.assertEqual(read_link_card(url), {"status": "unsupported"})
            opener.assert_not_called()

    @patch("x_link_preview.build_opener")
    def test_uses_published_x_tags_and_falls_back_to_safe_ogp(self, opener):
        opener.return_value.open.return_value = html_response("""
            <meta property="og:title" content="OGP">
            <meta name="twitter:title" content="固定版の見どころ &amp; 背景">
            <meta name="twitter:card" content="summary_large_image">
            <meta name="twitter:image" content="https://example.invalid/image.png">
            <meta property="og:image" content="/en/t/theme%3Aexample/opengraph-image?revision=28">
        """)
        self.assertEqual(read_link_card(THEME), {"status": "ready", "title": "固定版の見どころ & 背景",
                         "layout": "wide", "image": "https://plunode.net/en/t/theme%3Aexample/opengraph-image?revision=28"})
        self.assertIsInstance(opener.call_args.args[0], NoRedirects)
        request = opener.return_value.open.call_args.args[0]
        self.assertEqual(request.get_full_url(), THEME)
        self.assertEqual(request.get_header("User-agent"), "Twitterbot/1.0")

    @patch("x_link_preview.build_opener")
    def test_video_thumbnail_and_unavailable_or_missing_links(self, opener):
        opener.return_value.open.return_value = html_response("""
            <meta name="twitter:card" content="summary">
            <meta property="og:title" content="動画タイトル">
            <meta property="og:image" content="https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg">
        """)
        self.assertEqual(read_link_card(VIDEO), {"status": "ready", "title": "動画タイトル",
                         "layout": "compact", "image": "https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg"})
        opener.return_value.open.return_value = html_response("<title>タイトル</title>")
        self.assertEqual(read_link_card(VIDEO), {"status": "missing"})
        opener.return_value.open.side_effect = HTTPError(THEME, 302, "", {}, None)
        self.assertEqual(read_link_card(THEME), {"status": "unavailable"})
