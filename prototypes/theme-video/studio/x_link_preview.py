"""Read the public link metadata for a post without involving its delivery service."""
from html.parser import HTMLParser
import re
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qsl, unquote, urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from theme_media_bridge import ORIGINS


PLUNODE_HOSTS = {urlsplit(origin).netloc for origin in ORIGINS.values()}
VIDEO_HOST = "www.youtube.com"
VIDEO_THUMBNAILS = {"i.ytimg.com", "img.youtube.com"}


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, msg, headers, newurl):
        return None


class CardMetadata(HTMLParser):
    def __init__(self):
        super().__init__()
        self.values = {}

    def handle_starttag(self, tag, attrs):
        if tag != "meta":
            return
        data = dict(attrs)
        key = data.get("name") or data.get("property")
        value = (data.get("content") or "").strip()
        if key in {"twitter:card", "twitter:title", "twitter:image", "og:title", "og:image", "og:image:secure_url"} and value:
            self.values.setdefault(key, value)


def public_card_url(link):
    if not isinstance(link, str) or len(link) > 500 or any(char.isspace() for char in link):
        return None
    try:
        url = urlsplit(link)
    except ValueError:
        return None
    if url.scheme != "https" or url.fragment:
        return None
    if url.netloc in PLUNODE_HOSTS:
        if re.fullmatch(r"/s/[A-Za-z0-9_-]{12}", url.path) and not url.query:
            return url
        if url.path in ("/", "/en", "/en/") and not url.query:
            return url
        if (re.fullmatch(r"/(?:en/)?t/theme:[\w.:-]{1,114}", unquote(url.path), re.ASCII)
                and (not url.query or re.fullmatch(r"krev=[1-9][0-9]{0,9}", url.query))):
            return url
    if url.netloc == VIDEO_HOST and url.path == "/watch" and re.fullmatch(r"v=[\w-]{11}", url.query, re.ASCII):
        return url
    return None


def card_image(url, image):
    if not image or len(image) > 1500 or any(char.isspace() for char in image):
        return None
    try:
        candidate = urlsplit(urljoin(url.geturl(), image))
    except ValueError:
        return None
    hosts = VIDEO_THUMBNAILS if url.netloc == VIDEO_HOST else PLUNODE_HOSTS
    if candidate.scheme == "https" and candidate.netloc in hosts:
        return candidate.geturl()
    return None


def short_card_destination(short, location):
    if not location or not isinstance(location, str) or len(location) > 550:
        return None
    try:
        target = urlsplit(location)
        if target.scheme != "https" or target.netloc != short.netloc or target.fragment:
            return None
        if not re.fullmatch(r"/(?:en/)?t/theme:[\w.:-]{1,114}", unquote(target.path), re.ASCII):
            return None
        items = parse_qsl(target.query, keep_blank_values=True, strict_parsing=True, max_num_fields=5)
        query = dict(items)
        code = short.path.rsplit("/", 1)[-1]
        if len(items) == 5 and re.fullmatch(r"[1-9][0-9]{0,15}", query.get("krev", "")) and query == {
                "krev": query["krev"], "utm_source": "x", "utm_medium": "social",
                "utm_campaign": "theme_share", "utm_content": code}:
            return target
    except ValueError:
        return None
    return None


def open_card(url):
    opener = build_opener(NoRedirects())
    headers = {"User-Agent": "Twitterbot/1.0", "Accept": "text/html"}
    try:
        return url, opener.open(Request(url.geturl(), headers=headers), timeout=6)
    except HTTPError as error:
        with error:
            destination = short_card_destination(url, error.headers.get("Location")) if (
                url.path.startswith("/s/") and error.code == 302) else None
        if not destination:
            raise
        return destination, opener.open(Request(destination.geturl(), headers=headers), timeout=6)


def read_link_card(link):
    url = public_card_url(link)
    if not url:
        return {"status": "unsupported"}
    try:
        url, response = open_card(url)
        with response:
            if response.headers.get_content_type() != "text/html":
                return {"status": "missing"}
            html = response.read(256 * 1024).decode(response.headers.get_content_charset() or "utf-8", errors="replace")
    except HTTPError as error:
        error.close()
        return {"status": "not_found" if error.code in (404, 410) else "unavailable"}
    except (OSError, URLError, LookupError):
        return {"status": "unavailable"}
    parser = CardMetadata()
    parser.feed(html)
    tags = parser.values
    title = (tags.get("twitter:title") or tags.get("og:title") or "")[:500]
    image = next((value for key in ("twitter:image", "og:image:secure_url", "og:image")
                  if (value := card_image(url, tags.get(key)))), None)
    if not title and not image:
        return {"status": "missing"}
    return {"status": "ready", "title": title, "image": image,
            "layout": "compact" if tags.get("twitter:card") == "summary" else "wide"}
