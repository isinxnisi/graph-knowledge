"""Format theme and source links for YouTube descriptions."""
from urllib.parse import parse_qs, quote, unquote, urlsplit


def theme_link(snapshot, lang):
    path = "/en/t/" if lang == "en" else "/t/"
    return f"https://plunode.net{path}{quote(snapshot['themeId'], safe='')}?krev={int(snapshot['revision'])}"


def _link_key(value, canonical):
    if not value or any(c.isspace() or c in "<>" for c in value):
        return None
    try:
        url = urlsplit(value)
        if url.scheme not in ("http", "https") or not url.hostname or url.username or url.password:
            return None
    except ValueError:
        return None
    if url.netloc.lower() == "plunode.net" and not url.fragment:
        theme = urlsplit(canonical)
        revision = parse_qs(theme.query, keep_blank_values=True)
        query = parse_qs(url.query, keep_blank_values=True)
        same_page = unquote(url.path.rstrip("/")) == unquote(theme.path) and query == revision
        old_page = url.path in ("", "/") and query == {
            **revision, "ktheme": [unquote(theme.path.rsplit("/", 1)[-1])],
        }
        if same_page or old_page:
            return canonical
    return value


def reference_links(sources, canonical):
    entries = {}
    for source in sources or ():
        if not isinstance(source, dict) or not isinstance(source.get("url"), str):
            continue
        url = source["url"].strip()
        key = _link_key(url, canonical)
        if not key or key == canonical:
            continue
        label = " ".join(str(source.get("title") or "").split())
        if label == url:
            label = ""
        if key not in entries or not entries[key][0]:
            entries[key] = (label, url)
    return [f"{label}\n{url}" if label else url for label, url in entries.values()]


def clean_description_links(description, canonical):
    seen = set()
    blocks = []
    for block in description.split("\n\n"):
        lines = []
        removed = False
        for line in block.split("\n"):
            url = line.strip()
            key = _link_key(url, canonical)
            if not key:
                lines.append(line)
            elif key in seen:
                removed = True
            else:
                seen.add(key)
                lines.append(line.replace(url, key, 1))
        if not removed or any(line.strip() for line in lines):
            blocks.append("\n".join(lines))
    return "\n\n".join(blocks)
