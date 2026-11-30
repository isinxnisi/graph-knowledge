#!/usr/bin/env python3
"""Refresh the local advertising or purchase region table from DB-IP Lite."""
import argparse
import base64
import csv
import gzip
import hashlib
import io
import ipaddress
import json
from pathlib import Path
import re
import urllib.request

parser = argparse.ArgumentParser()
parser.add_argument("release", help="DB-IP monthly release, YYYY-MM")
parser.add_argument("--archive", type=Path, help="Use a previously downloaded official CSV.gz")
parser.add_argument("--purchase-regions", action="store_true", help="Generate the public purchase region table for JP, US, UK and AU")
args = parser.parse_args()
if not re.fullmatch(r"\d{4}-(?:0[1-9]|1[0-2])", args.release):
    parser.error("release must be YYYY-MM")
url = f"https://download.db-ip.com/free/dbip-country-lite-{args.release}.csv.gz"
if args.archive:
    archive = args.archive.read_bytes()
else:
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Referer": "https://db-ip.com/db/download/ip-to-country-lite"})
    with urllib.request.urlopen(request, timeout=60) as response:
        archive = response.read()
markets = {"JP": "JP", "US": "US", "GB": "UK", "AU": "AU"} if args.purchase_regions else {"JP": "JP"}
groups = {4: [], 6: []}
for first, last, country in csv.reader(io.StringIO(gzip.decompress(archive).decode())):
    if country not in markets:
        continue
    start, end = ipaddress.ip_address(first), ipaddress.ip_address(last)
    if start.version != end.version or int(start) > int(end):
        raise ValueError("Invalid source range")
    groups[start.version].append((int(start), int(end), markets[country]))
result = {"release": args.release, "source": url, "sha256": hashlib.sha256(archive).hexdigest(),
          "attribution": "IP Geolocation by DB-IP (https://db-ip.com)",
          "license": "https://creativecommons.org/licenses/by/4.0/",
          "derivation": "JP, US, UK and AU ranges only; adjacent ranges merged" if args.purchase_regions else "Japan ranges only; adjacent ranges merged"}
counts = {}
for version, ranges in groups.items():
    merged = []
    for start, end, market in sorted(ranges):
        if merged and market == merged[-1][2] and start <= merged[-1][1] + 1:
            merged[-1][1] = max(end, merged[-1][1])
        else:
            if merged and start <= merged[-1][1]:
                raise ValueError("Source ranges overlap across countries")
            merged.append([start, end, market])
    if {market for _, _, market in merged} != set(markets.values()):
        raise ValueError("Source is missing a supported country")
    width = 4 if version == 4 else 16
    if args.purchase_regions:
        # Each record is its first and last address followed by the two-byte market code.
        packed = b"".join(start.to_bytes(width, "big") + end.to_bytes(width, "big") + market.encode("ascii")
                          for start, end, market in merged)
        result[f"ipv{version}"] = base64.b64encode(packed).decode("ascii")
    else:
        digits = width * 2
        result[f"ipv{version}"] = [[f"{start:0{digits}x}", f"{end:0{digits}x}"] for start, end, _ in merged]
    counts[f"ipv{version}Ranges"] = len(merged)
name = "app/purchase-region-ranges.json" if args.purchase_regions else "data/advertising/japan-ranges.json"
target = Path(__file__).resolve().parents[1] / name
target.parent.mkdir(parents=True, exist_ok=True)
target.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n")
print(json.dumps({"release": args.release, **counts, "bytes": target.stat().st_size}))
