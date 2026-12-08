"""Find and request locally installed sound effects for the current film."""
import argparse
import json
from pathlib import Path
import time
import uuid


def main():
    parser = argparse.ArgumentParser(description="制作室の効果音カタログ")
    commands = parser.add_subparsers(dest="command", required=True)
    listing = commands.add_parser("list", help="登録済みの候補を検索します")
    listing.add_argument("query", nargs="?", default="")
    get = commands.add_parser("get", help="効果音を project/sound-effects/ に保存します")
    get.add_argument("id")
    args = parser.parse_args()
    work = Path(__file__).resolve().parent
    items = json.loads((work / "inputs/sfx-catalog.json").read_text(encoding="utf-8"))["items"]
    if args.command == "list":
        words = args.query.casefold().split()
        results = [item for item in items if all(word in " ".join(map(str, item.values())).casefold() for word in words)]
        print(json.dumps(results, ensure_ascii=False, indent=2))
        return
    effect = next((item for item in items if item["id"] == args.id), None)
    if effect is None:
        parser.error("カタログにある効果音IDを指定してください。")
    tag = ".sfx-" + uuid.uuid4().hex
    tmp = work / (tag + ".tmp")
    pending = work / (tag + ".request")
    result = work / (tag + ".result")
    tmp.write_text(args.id, encoding="utf-8")
    tmp.replace(pending)
    until = time.monotonic() + 20
    while not result.is_file():
        if time.monotonic() >= until:
            parser.exit(1, "制作室から効果音を受け取れませんでした。\n")
        time.sleep(.15)
    item = json.loads(result.read_bytes())
    result.unlink()
    if "error" in item:
        parser.exit(1, item["error"] + "\n")
    destination = work / "project" / "sound-effects" / (effect["id"] + ".wav")
    destination.parent.mkdir(parents=True, exist_ok=True)
    (work / (tag + ".wav")).replace(destination)
    print(json.dumps({**item, "file": destination.relative_to(work).as_posix()}, ensure_ascii=False))


if __name__ == "__main__":
    main()
