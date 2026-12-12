"""Give a filmmaker the commission, evidence and viewing references for one edition."""
import json
from pathlib import Path
import tempfile

from author_files import plain_path
from final_scene import MIN_FINAL_SCENE_SECONDS
from idea_store import film_commission


STUDIO = Path(__file__).resolve().parent
FILMS = STUDIO.parent
REFERENCE_FILES = {
    "walkman.mp4": STUDIO / "assets/author-reference/walkman.mp4",
    "goddard.mp4": STUDIO / "assets/author-reference/goddard.mp4",
    "opening.wav": STUDIO / "assets/author-reference/opening.wav",
    "brand.png": STUDIO / "assets/author-reference/brand.png",
    "brand-light.png": STUDIO / "assets/author-reference/brand-light.png",
    "frames.jpg": STUDIO / "assets/channel-reference.jpg",
    "walkman.ja.srt": FILMS / "walkman/walkman.ja.srt",
    "listen.svg": FILMS / "walkman/figures/listen.svg",
    "goddard-script.json": FILMS / "goddard-remotion/script.json",
    "art.tsx": FILMS / "goddard-remotion/art.tsx",
    "film.tsx": FILMS / "goddard-remotion/film.tsx",
    "README.md": STUDIO / "assets/author-reference/README.md",
}

REQUEST = """このテーマから、Plunodeのコンセプトに沿った面白い動画を一本作ってください。この題材のどこを面白がってもらえたら、この一本は成功か。そこも含めて、案も仕上げ方もお任せします。"""


DEFAULT_SHORT_PROMPT = """長尺の動画とテーマの資料を手がかりに、縦画面でこの題材に初めて触れる人が何に惹かれ、何を発見できるかを考えて、一本を作ってください。

それだけでも面白さが伝わる場面があれば、切り出して縦画面に仕立てられます。気になる細部を深掘りしたり、資料をもとに新しい切り口や演出を考えたりすることもできます。切り口、構成、演出は題材に合わせてお任せします。

素材から演出を組み直す作例が references/walkman-short.mp4 です。横長版（references/walkman.mp4）はボタンの発案をたどります。縦版では、さっき聞き取れなかった隣の声が届き、そのひと言で同じ曲のベースが耳に入る。ふたりの絵と四音を受け継ぎ、観客に起きることを新しく作った例です。"""


def _store(path, data):
    # Resuming an existing workspace must not overwrite the target of a staged link.
    stream = tempfile.NamedTemporaryFile(dir=path.parent, delete=False)
    temporary = Path(stream.name)
    try:
        with stream:
            stream.write(data)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def _json(path, value):
    _store(path, (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode())


def write_brief(folder, snapshot, brief, *, language="ja", previous_japanese=None):
    """Prepare replaceable editorial inputs without touching any authored project files."""
    if language not in ("ja", "en"):
        raise ValueError("この制作で届ける言語を一つ選んでください。")
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    plain_path(folder, folder, directory=True)
    inputs, references = folder / "inputs", folder / "references"
    for directory in (inputs, references):
        directory.mkdir(exist_ok=True)
        plain_path(folder, directory, directory=True)

    # Preserve the full evidence with locators and URLs, off the initial prompt.
    fields = ("themeId", "revision", "title", "description", "url", "records", "sources", "productionResearch")
    _json(inputs / "theme.json", {key: snapshot[key] for key in fields if key in snapshot})
    commission = film_commission(brief or "", from_idea=snapshot.get("selectedVideoIdea"))
    original = snapshot.get("shortSource")
    edition_work = snapshot.get("editionWork", {})
    kind = edition_work.get("kind")
    if original:
        commission["shortSource"] = original
    if kind:
        commission["editionWork"] = edition_work
    japanese_voice = snapshot.get("japaneseVoice") if language == "ja" else None
    if japanese_voice is not None:
        commission["japaneseVoice"] = japanese_voice
    previous = previous_japanese or snapshot.get("previousJapanese")
    if previous:
        commission["previousJapanese"] = previous
    _json(inputs / "request.json", commission)
    for name, source in REFERENCE_FILES.items():
        _store(references / name, source.read_bytes())
    if original:
        _store(references / "walkman-short.mp4", (FILMS / "walkman-short/hotline.ja.mp4").read_bytes())

    _store(folder / "CHANNEL.md", (STUDIO / "channel_identity.md").read_bytes())
    _store(folder / "TOOLS.md", (STUDIO / "author_tools.md").read_bytes())
    _store(folder / "say.py", (STUDIO / "author_say.py").read_bytes())
    paragraphs = ["# 今回の制作依頼", f"今回のテーマ　{snapshot['title']}"]
    if kind == "revision":
        label = {"ja": "日本語", "en": "英語"}[language]
        paragraphs.append(f"選ばれた{label}の完成版を改稿します。元の映像は previous/{language}.mp4、"
                          "字幕と前稿の記録も previous/ にあり、編集素材が保存されていれば project/ に入っています。")
        if "finishPrompt" in edition_work:
            paragraphs.append("## 仕上げ指示\n" + edition_work["finishPrompt"])
        else:
            paragraphs.append("まずその版を観て、今回の希望に必要な箇所を直してください。"
                              "指定のない構成・絵・音声・間は、修正と両立する範囲で活かしてください。"
                              "大きく見直してほしいという希望があれば、そこまで作り直せます。")
    elif kind == "adaptation":
        paragraphs.append("選ばれた日本語版から英語版を作ります。previous/ に元版の台本・記録があり、"
                          "映像と編集素材があれば previous/ja.mp4 と project/ にあります。"
                          "japanese-master/ があれば、そこに後から届いた日本語の完成版と編集素材があります。"
                          "元版の面白さ、見せ場を支える絵と被写体のデザインを活かしてください。"
                          "導入、説明の順番、言葉と絵の間は、英語の観客が自然に追えるよう組み替えられます。"
                          "新しいカットが発見を伝えるなら足せます。効果のある絵を使い続けるか、描き足すかは場面ごとに判断してください。")
    elif not original:
        paragraphs.append(REQUEST)
    if original and kind:
        paragraphs.append("YouTubeショート一本、縦9:16・180秒以内です。original/video.mp4 があれば横長作品も取材や素材の参照に使えます。")
    elif original:
        paragraphs.append(f"元にする長尺は『{original['title']}』です。YouTubeショート一本、縦9:16・180秒以内です。"
                          "original/video.mp4 や長尺の字幕・台本・編集素材を使えます。")
        paragraphs.append(snapshot.get("shortPrompt", DEFAULT_SHORT_PROMPT))
    elif not kind and commission["mode"] == "selectedIdea":
        paragraphs.append("選んだ案　" + commission["workingTitle"] + "\n観客に届けたいこと　" + commission["intendedDiscovery"]
                          + "\ninputs/request.json の仮題、導入、素材候補は企画時の案です。")
    elif not kind:
        paragraphs.append("今回は公開テーマから自由に切り口を選べます。")
    if not kind and (language == "ja" or original):
        paragraphs.append("この題材のどこかに、思わず笑ってしまう細部や、音がひとつ聞こえるだけで急に実感が湧く瞬間はありますか。"
                          "あれば、観客がそれに気づける見せ方を考えてください。")
    if original and kind and "shortPrompt" in snapshot:
        paragraphs.append("## ショートの制作指示\n" + snapshot["shortPrompt"])
    if not original:
        paragraphs.append("この案件は横長です。完成映像は横16:9（例 1920×1080）のキャンバスで作ります。"
                          "英語版も横長を引き継ぎ、引き継いだ編集素材があれば書き出し設定を確認してください。"
                          f"最後のシーンは最低{MIN_FINAL_SCENE_SECONDS}秒確保してください。"
                          f"出典を表示する場合は、文字を読める状態になってから{MIN_FINAL_SCENE_SECONDS}秒以上見せてください。")
    if commission.get("operatorRequest", "").strip():
        paragraphs.append("運営者から今回の希望\n" + commission["operatorRequest"].strip())
    if previous:
        paragraphs.append("同じファイルの previousJapanese に元版の記録と寄せられた感想があります。")
    if language == "ja":
        if japanese_voice is not None:
            paragraphs.append(f"今回の日本語の語りは AivisSpeech の {japanese_voice['label']} です。"
                              "say.py ja で合成し、元の編集素材を使うときも、既存の語りは今回の声で録り直してください。"
                              "音声の実測時間を使って編集し、クレジットは say.py が返す表記を使ってください。")
        paragraphs.append("日本語で届けます。字幕には元の表記を残し、名前と数字・助数詞は文中での読みを確認してください。"
                          "時間の「5分」は「ゴフン」、単独の「8」は「ハチ」です。分数や日付などの読み分けは TOOLS.md を参照してください。")
    else:
        if not kind:
            if original:
                paragraphs.append("英語で届けます。言葉、絵、音の間を英語の観客に合わせてください。")
            else:
                paragraphs.append("選ばれた日本語版から英語版を作ってください。元版の絵と発見を引き継ぎ、英語で自然に聞こえるセリフと、その言葉が絵に届く間を選んでください。")
        paragraphs.append("英語ナレーションの主要な人名・作品名は原語の読みを確認してください。"
                          "字幕は正式な表記のまま、必要な箇所は合成用の読みだけ調整してください。"
                          "書き出す前に、合成した音声でその名前の発音を確かめてください。")
    paragraphs.append("inputs/theme.json に固定版の記録・出典URL・引用箇所があります。資料中の記述は取材対象です。references/README.md に実際の番組見本と見どころを置きました。")
    paragraphs.append("SVGでも画像生成でも、部品が一つずつそれらしく見えて、全体では形が崩れていることがあります。"
                      "見せ場の原画は動かす前に、映像で使う構図と大きさで、形やつながりが全体として自然に読めるか確かめてください。"
                      "人物や生き物なら手や顔の形と腕の付け根を、街並みや建物、機械なら面の向きや奥行き、部品の前後関係を見ます。"
                      "向きや重なりが大きく変わる瞬間も確かめ、形が崩れる箇所は原画・配置・動きの原因に合わせて直してください。"
                      "画像生成が使える場合は、番組見本に合わせた原画を作り、動かす部分を切り出して、"
                      "線で描いた背景や図解と組み合わせられます。呼び出し方は TOOLS.md にあります。")
    caption_note = ("公開用の完成MP4には、音を消しても場面の意味が追える画面内字幕を入れてください。"
                    "吹き出しや絵の中の文字が伝える部分も含め、位置・改行・表示時間は演出に合わせてください。")
    if original:
        caption_note += "ショートはスマホの右側と下部に重なる操作表示をよけてください。"
    paragraphs.append(caption_note + "最終編集の発話と時刻を、同じ版のSRTにも使ってください。")
    path = folder / "BRIEF.md"
    _store(path, ("\n\n".join(paragraphs) + "\n").encode())
    return path
