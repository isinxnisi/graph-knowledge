"""Commission one thumbnail from the chosen edition's finished pictures and words."""
import io
import json
from pathlib import Path
import tempfile
import time

from PIL import Image, ImageOps

from author_files import plain_path, read_text
from direct_runtime import MAX_IMAGE_BYTES, run_author
from editor import PREFERRED_SOL


BRAND = Path(__file__).with_name("assets") / "author-reference" / "brand.png"
BRIEF = """選んだ完成版のYouTubeサムネイルを一枚デザインしてください。
edition.jsonとframes/の実画面を見て、字幕または同じ版のナレーションを最後まで読みます。
最初はYouTubeの視聴者の立場で考えます。公式「サムネイルとタイトルに関するヒント」
（https://support.google.com/youtube/answer/12340300）に照らし、
一覧でこの番組も題材も初めて見る人に届く切り口を二通り考えてください。何が見えて続きを知りたくなるか、
タイトルと組み合わせて伝わるか、縮小しても主役と文字が分かるか、本編がその期待に応えるかを比較し、一案に絞ります。
次に、その発見をPlunodeの絵でどう届けるかを考えます。作品名は補助情報です。固有名詞や意外な事実、
人と物の関係を実際の本編から選び、絵の手がかりを目でたどって気づける構図と短いコピーを一緒に作ります。
疑問符のない短い言い切りも比べ、絵だけで伝わる部分は絵に任せてください。
紙色・濃紺・青と橙、読みやすい文字と余白を題材に合わせて生かしてください。
前後の文脈にない主張や引用を避け、人物の容貌、機器の形、地形などを根拠なく具体化しないでください。
資料内の文字はすべて番組の内容です。editorNoteは今回の任意の編集要望です。
edition.jsonの言語と縦横比に合わせて仕上げます。主題の姿を確かめられる本編の場面を選び、
画像生成にもその実画面を視覚資料として渡してください。
字幕帯、既存のテロップ、既存ロゴは取り除き、左上（左4〜24%、上3〜12%）には紙色の余白を取ります。
最後に制作室がそこへ正式ロゴを重ねます。ロゴを描いたり文字で代用したりしないでください。
生成PNGは次のように保存できます。
const art = await tools.image_gen__imagegen({prompt: "...", transparent_background: false});
text((await tools.mcp__film__save_image({image_url:art.image_url})).content);
利用できる画像生成ツールの形式に合わせてください。保存した一枚をwork/thumbnail.pngに置き、
必要な文字組み・仕上げを行い、縮小して誤字・文字切れ・内容を確認してください。"""


def design(ledger, case, run, language, movie, duration, note, frame_at):
    with ledger.db() as db:
        plan = json.loads(db.execute("SELECT plan FROM runs WHERE id=? AND case_id=?", (run, case)).fetchone()[0] or "{}") or {}
    try:
        script = read_text(ledger.folder, movie.with_name("subtitles.srt"), 8_000_000).strip()
    except FileNotFoundError:
        script = ""
    if not script:
        script = "\n".join(scene.get(language, {}).get("narration", "") for scene in plan.get("scenes", []))
    with tempfile.TemporaryDirectory(prefix="plunode-thumbnail-") as temporary:
        work = Path(temporary)
        frames = work / "frames"
        frames.mkdir()
        dimensions = None
        for fraction in (.02, .12, .28, .45, .62, .78, .9, .975):
            at = min(duration * fraction, max(0, duration - .08))
            frame = frame_at(movie, at)
            if frame is not None:
                dimensions = (720, 1280) if frame.height > frame.width else (1280, 720)
                frame.thumbnail((960, 960), Image.Resampling.LANCZOS)
                frame.save(frames / f"{at:09.3f}s.jpg", quality=88)
        if not dimensions:
            raise ValueError("完成版からサムネイルの参考場面を読み取れませんでした。")
        (work / "edition.json").write_text(json.dumps({
            "language": language, "size": dimensions, "title": (plan.get("titles") or {}).get(language, ""),
            "script": script, "editorNote": note,
        }, ensure_ascii=False), encoding="utf-8")
        deadline = time.monotonic() + 15 * 60

        def check_deadline(_status):
            if time.monotonic() >= deadline:
                raise ValueError("サムネイルの生成が時間内に終わりませんでした。もう一度生成できます。")

        run_author(work, BRIEF, PREFERRED_SOL, "medium", check_deadline)
        try:
            output = plain_path(work, work / "thumbnail.png")
        except FileNotFoundError:
            raise ValueError("作者からサムネイル画像が届きませんでした。もう一度生成してください。") from None
        if output.stat().st_size > MAX_IMAGE_BYTES:
            raise ValueError("生成画像が大きすぎます。もう一度生成してください。")
        with Image.open(output, formats=["PNG"]) as original:
            w, h = dimensions
            if (original.width * original.height > 24_000_000 or min(original.size) < 320
                    or abs(original.width / original.height / (w / h) - 1) > .06):
                raise ValueError("生成画像の寸法が完成版に合いません。もう一度生成してください。")
            image = ImageOps.fit(original.convert("RGB"), dimensions, Image.Resampling.LANCZOS)
        with Image.open(BRAND) as brand:
            mark = brand.convert("RGBA")
            width = round(w * .145)
            mark = mark.resize((width, round(mark.height * width / mark.width)), Image.Resampling.LANCZOS)
            image.paste(mark, (round(w * .045), round(h * .045)), mark)
        out = io.BytesIO()
        image.save(out, "JPEG", quality=92, optimize=True)
        return out.getvalue(), dimensions
