"""Run inside an author workspace: python3 say.py ja 'spoken reading'."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import time
import uuid
import wave


# This file is also copied into the author's standalone workspace as say.py.
# Match whole numbers, including full-width digits. Leave identifiers, decimals,
# counters and fractions to the sentence reading or its explicit override.
_NUMBER_START = r"(?<![0-9０-９a-zA-Zａ-ｚＡ-Ｚ〇零一二三四五六七八九十百千万億兆])(?<!\d[.,，．])"
_NUMBER_END = r"$|[\s。、，,.．！？!?」』）)：:やとのがをにはでもか]"
_EIGHT = re.compile(_NUMBER_START + r"[8８](?![.,，．]\d)(?=" + _NUMBER_END + r")")
_FIVE_MINUTES = re.compile(
    _NUMBER_START + r"(?<!割)(?<![5５]分)[5５][ 　]*分"
    r"(?!の\s*[0-9０-９〇零一二三四五六七八九十百千万億兆])"
    r"(?=間|前|後|半|ほど|くらい|程度|以上|以内|未満|ごと|ずつ|かか|経|おき|" + _NUMBER_END + r")"
)


def common_japanese_reading(text):
    return _EIGHT.sub("ハチ", _FIVE_MINUTES.sub("ゴフン", text))


def speech_id(lang, reading, japanese_voice=None):
    parts = [lang, reading]
    if lang == "ja" and japanese_voice is not None:
        parts.extend(["aivis", japanese_voice["styleId"]])
    return hashlib.sha256(json.dumps(parts, ensure_ascii=False).encode()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description="合成したWAVのパスと実測秒数を表示します。")
    parser.add_argument("lang", choices=["ja", "en"])
    parser.add_argument("reading", help="発音させたい一文。日本語は必要な箇所をかなで渡せます。")
    args = parser.parse_args()
    if not 0 < len(args.reading.strip()) <= 4000:
        parser.error("発音する文を1〜4000文字で入力してください。")
    work = Path(__file__).resolve().parent
    request = work / "inputs/request.json"
    japanese_voice = None
    if args.lang == "ja" and request.is_file():
        japanese_voice = json.loads(request.read_text(encoding="utf-8")).get("japaneseVoice")
    reading = common_japanese_reading(args.reading) if args.lang == "ja" else args.reading
    key = speech_id(args.lang, reading, japanese_voice)
    name = ".speech-" + key
    result = work / (name + ".wav")
    if not result.exists():
        (work / (name + ".error")).unlink(missing_ok=True)
        pending = work / (name + "-" + uuid.uuid4().hex + ".tmp")
        pending.write_text(json.dumps({"lang": args.lang, "reading": reading}, ensure_ascii=False), encoding="utf-8")
        pending.replace(work / (name + ".json"))
    end = time.monotonic() + 240
    while not result.is_file():
        error = work / (name + ".error")
        if error.is_file():
            parser.exit(1, error.read_text(encoding="utf-8") + "\n")
        if time.monotonic() > end:
            parser.exit(1, "制作室から音声を受け取れませんでした。\n")
        time.sleep(.2)
    with wave.open(str(result), "rb") as audio:
        credit = "VOICEVOX:青山龍星" if args.lang == "ja" else "Kokoro-82M / af_heart"
        if japanese_voice is not None:
            credit = "AivisSpeech:" + japanese_voice["label"]
        print(json.dumps({"wav": result.name, "seconds": audio.getnframes() / audio.getframerate(),
                          "credit": credit}))


if __name__ == "__main__":
    main()
