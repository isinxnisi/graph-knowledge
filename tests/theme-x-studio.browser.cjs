const { test }=require("node:test");
const assert=require("node:assert/strict");
const { spawn }=require("node:child_process");
const { once }=require("node:events");
const { join }=require("node:path");
const { createInterface }=require("node:readline");
const { chromium }=require("playwright");

const fixture=String.raw`
from datetime import datetime, timedelta, timezone
from http.server import ThreadingHTTPServer
from server import Handler
from types import SimpleNamespace
from uuid import uuid4

id = "1869472122270123456"
when = (datetime.now(timezone.utc).replace(second=0,microsecond=0)+timedelta(days=1)).isoformat()
account = {"id": id, "username":"plunode_isolated", "paused":False, "buffer_ready":True, "buffer_language":"ja", "reserved":1, "next_post_at":when, "version":1, "mode":"auto",
           "settings":{"languages":["ja"],"times":["09:00","20:00"],"daily":2,"monthly":62,
                       "budgetCents":1240,"horizon":7,"intervalMinutes":180}}
english = {**account, "id":"1869472122270123457", "username":"plunode_en_isolated", "mode":"draft", "paused":True,
           "buffer_language":"en", "reserved":0, "next_post_at":None, "settings":{**account["settings"],"languages":["en"]}}
destinations = [{"language":"ja","handle":account["username"],"accountId":id},
                {"language":"en","handle":english["username"],"accountId":english["id"]}]
replenish = {}
model_preferences = {}
completed_themes = {}
post = {"id":"729a1e2d-f4be-495b-9bd2-337ef91de9b4","version":1,"theme_id":"theme:sample","theme_revision":7,
        "title":"隔離試験の固定版","body":"条件Aで結果が変わった。","link":"https://plunode.net/t/theme%3Asample?krev=7",
        "language":"ja","state":"scheduled","scheduled_at":when,"posted_at":None,"reason":None,
        "length":46,"video_id":"abcdefghijk","fact":"条件A限定","evidence":[],"observations":[]}
accepted = {**post, "id":"dcbbb5a3-3f32-4341-990f-caa43e79dbdc","title":"Buffer連携の隔離検証",
            "state":"accepted","provider":"buffer","buffer_id":"mock-post-a","buffer_status":"sending","buffer_actions":[],
            "text":"Bufferへ渡した投稿"}
drafts = [{**post, "id":"fc330732-a074-4eed-99c2-b03ba4cdaa73", "state":"draft",
           "scheduled_at":None, "body":"保存してある最初の案。",
           "link":"https://plunode.net/s/AbCdEf012_-3", "shareCode":"AbCdEf012_-3"}]
english_drafts = []
refinements = {}
versions = {drafts[0]["id"]:[{"version":1,"body":drafts[0]["body"],"saved_at":when}]}
published = [{**post, "id":"29da321c-f4aa-4195-a61a-5e872ab8919e", "state":"posted", "posted_at":when,
             "theme_id":"theme:completed", "title":"投稿を完了したテーマ", "body":"公開済みの案。"}]
videos = [
    {"themeId":"theme:sample", "themeTitle":"隔離試験の固定版", "videoId":"abcdefghijk", "lang":"ja", "status":"ready", "privacy":"public"},
    {"themeId":"theme:another", "themeTitle":"もう一つの公開テーマ", "videoId":"another1111", "lang":"ja", "status":"ready", "privacy":"public"},
    {"themeId":"theme:private", "themeTitle":"非公開テーマ", "videoId":"private0001", "lang":"ja", "status":"ready", "privacy":"private"},
    {"themeId":"theme:english", "themeTitle":"English video", "videoId":"english0001", "lang":"en", "status":"ready", "privacy":"public"},
]
excluded = []
failed_run = {"id":"aeffc0b9-9939-4619-a64b-36fa7e0eb561","state":"failed","reason":"VPSが投稿案の入力形式を受け付けませんでした。",
    "created":datetime.now(timezone.utc).timestamp(),"canRetryDelivery":True,
    "materialMode":"browse", "generation":{"model":"gpt-6.2-sol","effort":"high","usage":{"input_tokens":37},
        "output":'{"materialAccess":{"calls":1,"records":2}}'}}
control = {"paused": False}
def read(env, query):
    tab = query.get("tab")
    selected = english if query.get("accountId") == english["id"] else account
    upcoming = [item for item in [post]+drafts if item["state"]=="scheduled"]
    unselected = [item for item in drafts if item["state"]=="draft" and not item.get("adopted_at")]
    selected_drafts = [item for item in drafts if item["state"]=="draft" and item.get("adopted_at")]
    visible = (upcoming + [accepted] if tab == "planned" else unselected if tab == "draft" else published if tab == "posted"
               else selected_drafts if tab == "adopted" else [post] if tab == "issues" and post["state"] == "cancelled" else [])
    if selected is english:
        upcoming, visible = [], english_drafts if tab == "draft" else []
    if query.get("themeId"):
        visible = [item for item in visible if item["theme_id"] == query["themeId"]]
    for item in visible:
        item["text"] = item["body"] + "\n\n" + item["link"]
    return {"remote":{"adoptionEnabled":True,"adoptedScheduleEnabled":True,"postVersionsEnabled":True,"globalPaused":control["paused"],"account":selected,"accounts":[account,english],"schedule":upcoming,"posts":visible,"excluded":excluded,
                      "inventory":[{"theme_id":"theme:sample","count":len(drafts)}] if selected is account else [],
                      "draftCount":len(unselected) if selected is account else len(english_drafts),"adoptedCount":len(selected_drafts) if selected is account else 0,
                      "health":{"checked_at":datetime.now(timezone.utc).isoformat()},"syncedAt":datetime.now(timezone.utc).isoformat(),
                      "buffer":{"target":{"organization_name":"隔離組織","handle":selected["username"]},"destinations":destinations,
                                "freeRequests":1000,"requestLimit":800,"freeQueue":10,"usage":{"writes":0,"reads":0},
                                "url":"https://developers.buffer.com/guides/api-limits.html"}},
            "local":{"configured":True,"englishAdaptationEnabled":True,"refinementEnabled":True,"completedThemes":completed_themes,"replenish":False,"replenishAccounts":replenish,"modelAccounts":model_preferences,"runs":[failed_run] if selected is account else []},"operatorUrl":"https://plunode.net/operations/x-posts",
            }
def action(env,data):
    verb=data["action"]
    selected = english if data.get("accountId") == english["id"] else account
    if verb=="refinement-history": return {"refinements":refinements.get(data["postId"], [])}
    if verb=="post-versions": return {"versions":versions.get(data["postId"], []),"beforeVersion":None}
    if verb=="retry-delivery" and data["operationId"]==failed_run["id"]: failed_run.update(state="saved",reason=None,canRetryDelivery=False)
    if verb=="complete-theme":
        completed = completed_themes.setdefault(data["accountId"], {})
        if data["completed"]: completed[data["themeId"]] = data["title"]
        else: completed.pop(data["themeId"], None)
    if verb=="global-pause": control["paused"]=data["paused"]
    if verb=="pause": selected["paused"]=data["paused"]
    if verb=="settings": selected["settings"]=data["settings"]; selected["mode"]=data["mode"]
    if verb=="configure":
        if "replenish" in data: replenish[data["accountId"]]=data["replenish"]
        if "model" in data: model_preferences[data["accountId"]]=data["model"]
    if verb in ("preview-adopted-schedule","schedule-adopted"):
        candidates = [item for item in drafts if item["state"]=="draft" and item.get("adopted_at")]
        assert selected is account and candidates
        slot = (datetime.fromisoformat(when)+timedelta(days=1)).isoformat()
        confirmation = "a"*64
        if verb=="preview-adopted-schedule":
            return {"slots":[{"postId":candidates[0]["id"],"title":candidates[0]["title"],"scheduledAt":slot}],
                    "remaining":len(candidates)-1,"confirmation":confirmation}
        assert data["confirmation"]==confirmation
        candidates[0].update(state="scheduled",scheduled_at=slot,version=candidates[0]["version"]+1)
        return {"ok":True,"scheduled":1,"remaining":len(candidates)-1}
    if verb in ("edit","adopt","schedule"):
        target=next(item for item in [post]+drafts+english_drafts if item["id"]==data["postId"])
        if verb=="edit":
            target["body"]=data["body"]
            versions.setdefault(target["id"], []).insert(0, {"version":target["version"]+1,"body":data["body"],"saved_at":when})
        if verb=="adopt": target["adopted_at"]=when if data["adopted"] else None
        if verb=="schedule":
            target["scheduled_at"]=data["scheduledAt"]
            target["state"]="scheduled" if data["scheduledAt"] else "draft"
            target["adopted_at"]=target.get("adopted_at") or when
        target["version"]+=1
    if verb=="cancel": post["state"]="cancelled"; post["reason"]="operator"
    if verb=="generate" and data.get("sourceJapanese"):
        source=data["sourceJapanese"]
        japanese=next(item for item in drafts if item["id"]==source["postId"] and item.get("adopted_at"))
        assert selected is english and source["accountId"]==id and source["version"]==japanese["version"]
        body="Here is the English adaptation."
        from json import dumps
        english_drafts.append({**japanese, "id":str(uuid4()), "version":1, "language":"en", "adopted_at":None,
            "scheduled_at":None, "body":body, "generation":{"model":"gpt-6.2-sol", "effort":"high",
            "output":dumps({"body":body,"sourceJapanese":{"body":japanese["body"]},"reviewJapanese":"英語本文の確認用和訳です。"})}})
    elif verb=="generate" and data.get("refinement"):
        direction=data["refinement"]
        target=next(item for item in drafts if item["id"]==direction["postId"])
        assert target["version"]==direction["version"] and direction["tab"]=="draft"
        refinements.setdefault(target["id"], []).insert(0, {"baseBody":target["body"],"baseVersion":target["version"],
            "instructions":direction["instructions"],"body":"読者へ伝わる推敲案。","length":57,"valid":True,
            "created":datetime.now(timezone.utc).timestamp(),"generation":{"model":"gpt-6.2-sol","effort":"high"}})
    elif verb=="generate":
        assert "replace" not in data
        drafts.append({**post, "id":str(uuid4()), "state":"draft", "scheduled_at":None, "body":"既存案と見どころが違う別案。"})
    if verb=="count": return {"length":57,"valid":True}
    if verb=="exclude":
        if data["excluded"]: excluded.append(data["themeId"])
        else: excluded.remove(data["themeId"])
    return {"ok":True}
server = ThreadingHTTPServer(("127.0.0.1",0), Handler)
server.ledger = None
server.access = None
server.youtube = SimpleNamespace(summary=lambda: {"items":videos})
server.placements = SimpleNamespace(summary=lambda: [])
server.x_posting = SimpleNamespace(read=read,action=action,
    models=lambda: {"items":[{"id":"gpt-6.2-sol","label":"GPT-6.2-Sol ／ 高","family":"Sol"},
                     {"id":"claude-sonnet-5-5@high","label":"Claude Sonnet 5.5 ／ 高","family":"Claude"}],
                     "defaultId":"gpt-6.2-sol"})
print("http://127.0.0.1:"+str(server.server_port), flush=True)
server.serve_forever()
`;

test("X投稿はPCとスマホで設定・編集・停止・取消が操作できる", {timeout:90_000},async()=>{
  const python=spawn(process.env.PLUNODE_STUDIO_TEST_PYTHON||"python",["-B","-c",fixture],{
    cwd:join(__dirname,"..","prototypes","theme-video","studio"),
    stdio:["ignore","pipe","pipe"],
    windowsHide:true,
  });
  let stderr="";
  python.stderr.on("data",chunk=>{stderr+=chunk.toString();});
  const lines=createInterface({input:python.stdout});
  let browser;
  try{
    const root=await Promise.race([
      once(lines,"line").then(([line])=>line), once(python,"exit").then(()=>{throw Error(stderr);}),
    ]);
    browser=await chromium.launch({headless:true,...(process.env.PLUNODE_STUDIO_BROWSER?{channel:process.env.PLUNODE_STUDIO_BROWSER}:{})});
    const page=await browser.newPage({viewport:{width:1440,height:960}});
    await page.addInitScript(()=>{
      Object.defineProperty(navigator,"clipboard",{value:{async writeText(text){window.copiedXText=text;}}});
    });
    await page.route("**/api/models",route=>route.fulfill({json:{items:[],authorItems:[]}}));
    await page.route("**/api/cases",route=>route.fulfill({json:{items:[]}}));
    let shortLinkPublished=false;
    await page.route("**/api/x-link-preview?**",async route=>{
      const url=new URL(route.request().url()).searchParams.get("url");
      assert(["https://plunode.net/t/theme%3Asample?krev=7","https://plunode.net/s/AbCdEf012_-3"].includes(url));
      if(!shortLinkPublished&&url.endsWith("/s/AbCdEf012_-3"))return route.fulfill({json:{status:"not_found"}});
      await route.fulfill({json:{status:"ready",title:"公開版のOGPタイトル",image:"https://plunode.net/test-preview.png",layout:"wide"}});
    });
    await page.route("https://plunode.net/test-preview.png",route=>route.fulfill({
      contentType:"image/png",body:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2sAAAAASUVORK5CYII=","base64"),
    }));
    await page.goto(root+"/#x-posts");
    const heading=page.getByRole("heading",{name:"日本語 · @plunode_isolated"});
    await heading.waitFor();
    const draftGroup=page.locator(".x-draft-group");
    const original=page.locator("#x-post-fc330732-a074-4eed-99c2-b03ba4cdaa73");
    await original.locator(".x-preview").waitFor();
    assert.equal(await original.evaluate(item=>item.tagName),"ARTICLE");
    assert.equal(await original.locator(".x-link-card").getAttribute("href"),"https://plunode.net/s/AbCdEf012_-3");
    await original.getByText("リンク先を開けません。公開状態を確認してください。").waitFor();
    shortLinkPublished=true;
    await page.getByRole("button",{name:"更新",exact:true}).click();
    await original.getByText("公開版のOGPタイトル").waitFor();
    await original.getByRole("button",{name:"投稿文をコピー",exact:true}).click();
    assert.equal(await page.evaluate(()=>window.copiedXText),"保存してある最初の案。\n\nhttps://plunode.net/s/AbCdEf012_-3");
    assert.equal(await draftGroup.evaluate(item=>item.open),true);

    const completedMark=page.getByRole("checkbox",{name:"「隔離試験の固定版」の下書き完了"});
    await original.getByRole("button",{name:"採用",exact:true}).click();
    await original.getByText("採用済み",{exact:true}).waitFor();
    assert.equal(await original.getByLabel("投稿日時（JST）").count(),0);
    await completedMark.check();
    const archive=page.locator(".x-completed-themes");
    const archiveHeading=archive.locator(":scope > summary");
    await archiveHeading.getByText("完了済みの下書き 1テーマ",{exact:true}).waitFor();
    assert.equal(await archive.evaluate(item=>item.open),false);
    assert.equal(await original.locator(".x-preview").isVisible(),false);
    await page.getByRole("button",{name:"テーマ一覧",exact:true}).click();
    await page.locator(".x-theme-list").getByRole("link",{name:"隔離試験の固定版",exact:true}).waitFor();
    assert.equal(await completedMark.count(),0);
    assert.equal(await archive.count(),0);
    await page.getByRole("button",{name:"採用済み",exact:true}).click();
    await original.getByLabel("投稿日時（JST）").waitFor();
    const plan=page.getByRole("region",{name:"採用済み案の予定案"});
    await page.getByRole("button",{name:"空き枠から予定を組む"}).click();
    await plan.getByText("隔離試験の固定版",{exact:true}).waitFor();
    assert.equal(await original.getByLabel("投稿日時（JST）").inputValue(),"");
    await plan.getByRole("button",{name:"閉じる",exact:true}).click();
    await plan.waitFor({state:"hidden"});
    await page.getByRole("button",{name:"空き枠から予定を組む"}).click();
    await plan.getByRole("button",{name:"1件を予約する"}).click();
    await page.getByText("1件を予約しました。",{exact:true}).waitFor();
    await original.getByRole("button",{name:"予約を外す"}).click();
    await page.getByText("予約を外し、採用済みに戻しました。",{exact:true}).waitFor();
    await page.getByRole("button",{name:"採用済み",exact:true}).click();
    await original.getByLabel("投稿日時（JST）").waitFor();
    assert.equal(await archive.count(),0);
    await page.getByRole("button",{name:"下書き",exact:true}).click();
    await archiveHeading.waitFor();
    await page.reload();
    await archiveHeading.waitFor();
    await archiveHeading.click();
    assert.equal(await completedMark.isChecked(),true);
    assert.equal(await draftGroup.evaluate(item=>item.open),false);
    await draftGroup.locator(":scope > summary").click();
    await original.locator(".x-preview").waitFor();
    await completedMark.uncheck();
    await archive.waitFor({state:"detached"});
    await original.locator(".x-preview").waitFor();
    await original.getByRole("button",{name:"採用を取り消す",exact:true}).click();
    await original.getByRole("button",{name:"採用",exact:true}).waitFor();

    const visibleModel=page.getByLabel("生成モデル");
    assert.equal(await visibleModel.isVisible(),true);
    assert.equal(await page.getByLabel("資料の読み方").isVisible(),true);
    assert.equal(await page.getByRole("button",{name:"テーマ自動選択で生成"}).isVisible(),true);
    assert.equal(await page.getByLabel("投稿に載せるリンク").isVisible(),false);
    const ungenerated=page.locator(".x-ungenerated-themes");
    assert.equal(await ungenerated.evaluate(item=>item.open),false);
    await ungenerated.locator(":scope > summary").click();
    await ungenerated.getByRole("link",{name:"もう一つの公開テーマ",exact:true}).waitFor();
    assert.equal(await ungenerated.getByRole("button",{name:"もう一つの公開テーマの案を作る"}).isEnabled(),true);
    assert.equal(await ungenerated.getByRole("link",{name:"非公開テーマ",exact:true}).count(),0);
    await ungenerated.locator(":scope > summary").click();
    await Promise.all([page.waitForResponse(response=>response.url().includes("/api/x-posts?")&&response.url().includes("tab=draft")),
      visibleModel.selectOption("claude-sonnet-5-5@high")]);
    assert.equal(await visibleModel.inputValue(),"claude-sonnet-5-5@high");
    const generationProblem=page.locator(".x-generation-problem");
    assert.match(await generationProblem.textContent(),/直近の案を保存できませんでした.*VPSが投稿案の入力形式/);
    assert.equal(await page.getByRole("button",{name:"下書き",exact:true}).getAttribute("aria-pressed"),"true");
    const draftToggle=draftGroup.locator(":scope > summary");
    await draftToggle.click();
    assert.equal(await original.locator(".x-preview").isVisible(),false);
    await Promise.all([page.waitForResponse(response=>response.url().includes("/api/x-posts?")&&response.url().includes("tab=draft")),
      page.getByRole("button",{name:"更新",exact:true}).click()]);
    assert.equal(await draftGroup.evaluate(item=>item.open),false);
    await draftToggle.click();
    await original.locator(".x-preview").waitFor();
    assert.equal(await draftGroup.getByRole("button",{name:"別案を追加"}).isVisible(),true);

    await page.getByRole("button",{name:"投稿済み",exact:true}).click();
    const complete=page.locator(".x-completed-group");
    await complete.locator(":scope > summary").waitFor();
    assert.equal(await complete.evaluate(item=>item.open),false);
    assert.equal(await complete.locator(".x-preview").isVisible(),false);
    await complete.locator(":scope > summary").click();
    await complete.locator(".x-preview").waitFor();
    await complete.locator(":scope > summary").click();
    assert.equal(await complete.locator(".x-preview").isVisible(),false);

    await page.getByRole("button",{name:"テーマ一覧",exact:true}).click();
    const themeList=page.locator(".x-theme-list");
    const theme=themeList.getByRole("link",{name:"隔離試験の固定版"});
    await theme.waitFor();
    assert.equal(await themeList.getByRole("link").count(),2);
    const search=page.getByLabel("テーマ名で絞り込み");
    await search.fill("もう一つ");
    assert.equal(await themeList.getByRole("link").count(),1);
    await search.clear();

    const settings=page.locator("#x-desk-settings");
    const openDetails=async details=>{
      if(!await details.evaluate(item=>item.open))await details.locator(":scope > summary").click();
    };
    assert.equal(await settings.evaluate(item=>item.open),false);
    await openDetails(settings);
    await page.getByText("Buffer投稿先 隔離組織 · @plunode_isolated",{exact:true}).waitFor();
    await page.getByRole("button",{name:"予定",exact:true}).click();
    await page.locator(".x-post-row .x-post-meta").filter({hasText:"Bufferで公開処理中"}).waitFor();
    await openDetails(page.locator("#x-generation-history"));
    await page.getByText(/gpt-6.2-sol ／ 高 · 資料を開く（1回・2件）/).waitFor();
    await page.getByRole("button",{name:"生成済みの案を再送"}).click();
    await page.getByText(/VPSで受領済み/).waitFor();
    await generationProblem.waitFor({state:"hidden"});
    await page.getByText("直近の案を保存済み",{exact:true}).waitFor();

    const japanese=page.getByRole("button",{name:/^日本語 · @plunode_isolated/});
    const english=page.getByRole("button",{name:/^English · @plunode_en_isolated/});
    assert.equal(await japanese.getAttribute("aria-pressed"),"true");
    await english.click();
    await page.getByRole("heading",{name:"English · @plunode_en_isolated"}).waitFor();
    assert.equal(await page.getByText("条件Aで結果が変わった。",{exact:false}).count(),0);
    const frequency=page.locator("#x-frequency-settings");
    await openDetails(frequency);
    await page.getByLabel("1日の上限",{exact:true}).fill("3");
    await page.getByRole("button",{name:"VPSへ設定を保存"}).click();
    await page.getByText("VPSで操作を受領しました。",{exact:true}).waitFor();
    await openDetails(page.locator("#x-connection-settings"));
    const replenish=page.getByLabel("@plunode_en_isolated の候補を制作室の起動中に自動補充");
    await replenish.check();
    await Promise.all([page.waitForResponse(response=>response.url().includes("/api/x-posts?")),
      page.getByRole("button",{name:"制作室の設定を保存"}).click()]);
    await japanese.click();
    await heading.waitFor();
    await page.getByLabel("1日の上限",{exact:true}).fill("1");
    await page.getByRole("button",{name:"VPSへ設定を保存"}).click();
    await page.getByText("VPSで操作を受領しました。",{exact:true}).waitFor();
    assert.equal(await page.getByLabel("1日の上限",{exact:true}).inputValue(),"1");
    await page.setViewportSize({width:390,height:844});
    await english.click();
    await page.getByRole("heading",{name:"English · @plunode_en_isolated"}).waitFor();
    assert.equal(await page.getByLabel("1日の上限",{exact:true}).inputValue(),"3");
    assert.equal(await replenish.isChecked(),true);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
    await japanese.click();
    await heading.waitFor();
    const delivery=page.getByRole("group",{name:"予約投稿",exact:true});
    const selectedDelivery=delivery.getByRole("group",{name:"選択中の投稿先"});
    const globalDelivery=delivery.getByRole("group",{name:"全投稿先"});
    await selectedDelivery.getByText("この投稿先は予約時刻に送信",{exact:true}).waitFor();
    assert.equal(await page.getByLabel("動作",{exact:true}).count(),0);
    await globalDelivery.getByRole("button",{name:"全体を停止",exact:true}).click();
    await globalDelivery.getByText("全体停止中",{exact:true}).waitFor();
    await english.click();
    await page.getByRole("heading",{name:"English · @plunode_en_isolated"}).waitFor();
    await selectedDelivery.getByText("この投稿先は停止中",{exact:true}).waitFor();
    const enabling=[];
    const recordEnable=request=>{
      if(request.method()==="POST"&&request.url().endsWith("/api/x-posts")){
        const data=request.postDataJSON();
        if(["settings","pause"].includes(data.action))enabling.push(data);
      }
    };
    page.on("request",recordEnable);
    await selectedDelivery.getByRole("button",{name:"この投稿先を有効にする",exact:true}).click();
    await selectedDelivery.getByText("この投稿先は有効",{exact:true}).waitFor();
    page.off("request",recordEnable);
    assert.deepEqual(enabling.map(({action,mode,paused})=>({action,mode,paused})),[
      {action:"settings",mode:"auto",paused:undefined},{action:"pause",mode:undefined,paused:false},
    ]);
    assert(enabling.every(request=>request.accountId==="1869472122270123457"));
    await globalDelivery.getByText("再開する投稿先 @plunode_isolated、@plunode_en_isolated",{exact:true}).waitFor();
    await japanese.click();
    await heading.waitFor();
    await selectedDelivery.getByRole("button",{name:"この投稿先を停止",exact:true}).click();
    await selectedDelivery.getByText("この投稿先は停止中",{exact:true}).waitFor();
    await globalDelivery.getByText("再開する投稿先 @plunode_en_isolated",{exact:true}).waitFor();
    await globalDelivery.getByRole("button",{name:"全体停止を解除",exact:true}).click();
    await globalDelivery.getByText("全体停止なし",{exact:true}).waitFor();
    await selectedDelivery.getByText("この投稿先は停止中",{exact:true}).waitFor();
    await selectedDelivery.getByRole("button",{name:"この投稿先の送信を開始",exact:true}).click();
    await selectedDelivery.getByText("この投稿先は予約時刻に送信",{exact:true}).waitFor();
    await settings.locator(":scope > summary").click();

    const row=page.locator("#x-post-729a1e2d-f4be-495b-9bd2-337ef91de9b4");
    const preview=row.locator(".x-preview");
    await preview.waitFor();
    const previewBody=preview.locator(".x-preview-body");
    await row.getByText("本文を変更",{exact:true}).click();
    const editedBody="編集した新しい本文です。\n\n続きに根拠を置きます。";
    const linkCard=preview.getByRole("link",{name:/公開版のOGPタイトル/});
    await linkCard.waitFor();
    assert.equal(await linkCard.getAttribute("href"),"https://plunode.net/t/theme%3Asample?krev=7");
    assert.equal(await linkCard.locator("img").getAttribute("src"),"https://plunode.net/test-preview.png");
    const palette=page.getByRole("group",{name:"プレビュー配色"});
    const dark=palette.getByRole("button",{name:"ダーク",exact:true});
    const light=palette.getByRole("button",{name:"ライト",exact:true});
    const canvas=preview.locator(".x-preview-surface");
    const outsideColors=()=>page.evaluate(()=>[document.body,document.querySelector(".x-preview-bar")]
      .map(element=>[getComputedStyle(element).backgroundColor,getComputedStyle(element).color]));
    const originalColors=await outsideColors();
    const previewColors=()=>canvas.evaluate(element=>[
      getComputedStyle(element).backgroundColor,
      getComputedStyle(element.querySelector(".x-preview-body")).color,
      getComputedStyle(element.querySelector(".x-link-card")).backgroundColor,
    ]);
    assert.equal(await dark.getAttribute("aria-pressed"),"true");
    assert.deepEqual(await previewColors(),["rgb(16, 21, 24)","rgb(237, 242, 244)","rgb(24, 31, 37)"]);
    await light.click();
    assert.equal(await light.getAttribute("aria-pressed"),"true");
    assert.deepEqual(await previewColors(),["rgba(0, 0, 0, 0)","rgb(24, 40, 45)","rgb(243, 247, 247)"]);
    assert.deepEqual(await outsideColors(),originalColors);
    assert.equal(await row.getByLabel("本文",{exact:true}).isVisible(),true);
    await dark.click();
    assert.equal(await dark.getAttribute("aria-pressed"),"true");
    await page.setViewportSize({width:1280,height:900});
    const narrow=(await previewBody.boundingBox()).width;
    assert(narrow<310);
    assert.equal(await preview.getByRole("button",{name:"スマホ幅"}).getAttribute("aria-pressed"),"true");
    await preview.getByRole("button",{name:"PC幅"}).click();
    assert((await previewBody.boundingBox()).width>narrow);
    await preview.getByRole("button",{name:"スマホ幅"}).click();
    await page.setViewportSize({width:390,height:844});
    await row.getByLabel("本文",{exact:true}).fill(editedBody);
    assert.equal(await previewBody.textContent(),editedBody);
    await row.getByText("57/280",{exact:true}).waitFor();
    await Promise.all([page.waitForResponse(response=>response.url().includes("/api/x-posts?")
        &&response.request().method()==="GET"),row.getByRole("button",{name:"本文を保存"}).click()]);
    const saved=await page.request.get(root+"/api/x-posts?tab=planned");
    assert.equal((await saved.json()).remote.posts.find(item=>item.id.includes("729a1e2d")).body,editedBody);
    assert.equal(await previewBody.textContent(),editedBody);
    assert.equal(await previewBody.evaluate(element=>getComputedStyle(element).whiteSpace),"pre-wrap");
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
    await row.getByRole("button",{name:"この候補を取消"}).click();
    await row.waitFor({state:"hidden"});
    await page.getByRole("button",{name:"要対応",exact:true}).click();
    await row.locator(".x-row-state").getByText("取消済み",{exact:true}).waitFor();

    await page.getByRole("button",{name:"テーマ一覧",exact:true}).click();
    await theme.click();
    await page.getByRole("heading",{name:"隔離試験の固定版",exact:true}).waitFor();
    await original.locator(".x-preview").waitFor();
    await openDetails(page.locator("#x-theme-options"));
    const exclude=page.getByRole("button",{name:"このテーマを対象外にする"});
    const include=page.getByRole("button",{name:"このテーマの対象除外を解除"});
    await exclude.click();
    await include.waitFor();
    assert.equal(await page.getByRole("button",{name:"別案を追加"}).isDisabled(),true);
    await include.click();
    await page.getByRole("button",{name:"別案を追加"}).waitFor();
    await openDetails(page.locator("#x-post-generation"));
    const reading=page.getByLabel("資料の読み方");
    await reading.selectOption("気になる資料を開く（試用）");
    const captureGenerate=button=>Promise.all([
      page.waitForRequest(request=>request.method()==="POST"&&request.url().endsWith("/api/x-posts")
        &&request.postDataJSON().action==="generate"),button.click(),
    ]).then(([request])=>request.postDataJSON());
    const addition=await captureGenerate(page.getByRole("button",{name:"別案を追加"}));
    assert.equal(addition.materialMode,"browse");
    assert.equal(addition.themeId,"theme:sample");
    assert.equal(addition.replace,undefined);
    await page.locator(".x-post-row .x-preview-body").getByText("既存案と見どころが違う別案。",{exact:true}).waitFor();
    assert.equal(await page.locator(".x-post-row").count(),2);
    assert.equal(await reading.inputValue(),"browse");
    await page.setViewportSize({width:1920,height:1080});
    const boxes=page.locator(".x-post-variants .x-preview");
    const left=await boxes.first().boundingBox(), right=await boxes.last().boundingBox();
    assert.equal(left.y,right.y);
    assert(right.x-left.x-left.width<70);
    const rowsAtWidth=async width=>{
      await page.setViewportSize({width,height:1080});
      return page.locator(".x-post-variants").evaluate(grid=>{
        const extras=Array.from({length:4},()=>{
          const item=document.createElement("article");
          item.className="x-post-row";
          item.style.height="20px";
          grid.append(item);
          return item;
        });
        const tops=[...grid.children].map(item=>item.getBoundingClientRect().top);
        for(const item of extras)item.remove();
        return tops;
      });
    };
    for(const width of [1920,2500]){
      const rows=await rowsAtWidth(width);
      assert(rows.slice(0,5).every(y=>Math.abs(y-rows[0])<1),JSON.stringify(rows));
      assert(rows[5]>rows[0]);
    }
    await original.getByRole("button",{name:"PC幅"}).click();
    assert((await boxes.first().boundingBox()).width>left.width);
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
    const postID="fc330732-a074-4eed-99c2-b03ba4cdaa73";
    const revisionPanel=page.locator("#x-post-refine-"+postID);
    await openDetails(revisionPanel);
    await revisionPanel.getByLabel("修正したい点").fill("冒頭を短く");
    const refinement=await captureGenerate(revisionPanel.getByRole("button",{name:"推敲案を生成"}));
    assert.deepEqual(refinement.refinement,{postId:postID,version:5,tab:"draft",instructions:"冒頭を短く"});
    assert.equal(refinement.replace,undefined);
    assert.notEqual(addition.operationId,refinement.operationId);
    await revisionPanel.getByText("読者へ伝わる推敲案。",{exact:true}).waitFor();
    const originalPreview=page.locator(".x-post-row .x-preview-body").filter({hasText:"読者へ伝わる推敲案。"});
    assert.equal(await originalPreview.count(),0);
    await revisionPanel.getByRole("button",{name:"この推敲案を本文欄に入れる"}).click();
    const editPanel=page.locator("#x-post-edit-"+postID);
    await editPanel.getByRole("button",{name:"本文を保存"}).click();
    await originalPreview.waitFor();
    await page.reload();
    await originalPreview.waitFor();
    const historyPanel=page.locator("#x-post-versions-"+postID);
    await openDetails(historyPanel);
    await historyPanel.getByText(/版 1$/, {exact:false}).click();
    await historyPanel.getByRole("button",{name:"この版を本文欄に戻す"}).click();
    assert.equal(await editPanel.getByLabel("本文",{exact:true}).inputValue(),"保存してある最初の案。");
    await editPanel.getByRole("button",{name:"本文を保存"}).click();
    await page.locator(".x-post-row .x-preview-body").getByText("保存してある最初の案。",{exact:true}).waitFor();
    assert.equal(await page.locator(".x-post-row").count(),2);

    const candidate=page.locator(".x-post-row").filter({hasText:"既存案と見どころが違う別案。"});
    assert.equal(await candidate.getByLabel("投稿日時（JST）").count(),0);
    await candidate.getByRole("button",{name:"採用",exact:true}).click();
    await candidate.getByText("採用済み",{exact:true}).waitFor();
    assert.equal(await candidate.locator(".x-preview").isVisible(),true);
    assert.equal(await candidate.getByLabel("投稿日時（JST）").count(),0);
    await completedMark.check();
    await archiveHeading.waitFor();
    assert.equal(await candidate.locator(".x-preview").isVisible(),false);
    assert.equal(await archive.locator(".x-preview").count(),2);
    await archiveHeading.click();
    await completedMark.uncheck();
    await archive.waitFor({state:"detached"});
    await page.getByRole("button",{name:"採用済み",exact:true}).click();
    await candidate.getByText("採用済み",{exact:true}).waitFor();
    await candidate.getByRole("button",{name:"採用を取り消す"}).click();
    await candidate.waitFor({state:"detached"});
    await page.getByRole("button",{name:"下書き",exact:true}).click();
    await candidate.getByRole("button",{name:"採用",exact:true}).click();
    await candidate.getByText("採用済み",{exact:true}).waitFor();
    await page.getByRole("button",{name:"採用済み",exact:true}).click();
    await candidate.getByLabel("投稿日時（JST）").fill("2027-01-20T20:00");
    await candidate.getByRole("button",{name:"日時を予約"}).click();
    await candidate.waitFor({state:"detached"});
    await page.getByRole("button",{name:"予定",exact:true}).click();
    await candidate.getByRole("button",{name:"予約を外す"}).click();
    await candidate.waitFor({state:"detached"});
    await page.getByRole("button",{name:"採用済み",exact:true}).click();
    await candidate.getByRole("button",{name:"採用を取り消す"}).waitFor();

    const englishRequest=page.waitForRequest(request=>request.method()==="POST"&&
      request.url().endsWith("/api/x-posts")&&request.postDataJSON().sourceJapanese);
    await candidate.getByRole("button",{name:"英語案を作る"}).click();
    const translation=(await englishRequest).postDataJSON();
    assert.equal(translation.accountId,"1869472122270123457");
    assert.equal(translation.language,"en");
    assert.equal(translation.sourceJapanese.accountId,"1869472122270123456");
    assert.equal(translation.sourceJapanese.tab,"adopted");
    const englishCard=page.locator(".x-post-row").filter({has:page.getByText("日本語で確認",{exact:true})});
    await englishCard.waitFor();
    const compare=englishCard.getByText("日本語で確認",{exact:true});
    await compare.click();
    await englishCard.getByText("英語本文の確認用和訳です。",{exact:true}).waitFor();
    await englishCard.locator(".x-translation-review").getByText("既存案と見どころが違う別案。",{exact:true}).waitFor();
    await englishCard.getByText("本文を変更",{exact:true}).click();
    await englishCard.getByLabel("本文",{exact:true}).fill("The English draft was edited.");
    await englishCard.getByRole("button",{name:"本文を保存"}).click();
    await englishCard.getByText("英語本文は生成後に編集されています。",{exact:true}).waitFor();
    assert.equal(await englishCard.getByText("英語本文の確認用和訳です。",{exact:true}).count(),0);
    await japanese.click();
    await light.click();
    await page.reload();
    await light.waitFor();
    assert.equal(await light.getAttribute("aria-pressed"),"true");
    assert.equal(await page.locator(".x-list").getAttribute("data-preview-theme"),"light");

    await page.route("**/api/themes",route=>route.fulfill({json:{items:[
      {id:"theme:sample",title:"隔離試験の固定版",firstPublishedAt:"2026-11-08T00:00:00Z"},
      {id:"theme:another",title:"もう一つの公開テーマ",firstPublishedAt:"2026-11-14T00:00:00Z"},
    ]}}));
    await page.route("**/api/cases",route=>route.fulfill({json:{items:[
      {id:"fixture-case",themeId:"theme:sample",title:"制作済みの動画",completedLangs:["ja"]},
    ]}}));
    await page.route("**/api/theme-video/checks",route=>route.fulfill({json:{checks:{}}}));
    await page.setViewportSize({width:1680,height:1000});
    await page.getByRole("link",{name:"テーマ別動画",exact:true}).click();
    const themeHeaders=page.locator(".theme-video-header");
    await themeHeaders.last().waitFor();
    const layout=await themeHeaders.evaluateAll(headers=>headers.map(header=>{
      const controls=[header.querySelector(".theme-video-posts"),header.querySelector(".theme-video-checks"),
        header.querySelector(".quiet")].map(element=>element.getBoundingClientRect());
      const center=controls.map(rect=>rect.top+rect.height/2);
      return {color:getComputedStyle(header).backgroundColor,
        sameRow:Math.max(...center)-Math.min(...center)<2,
        ordered:controls[0].right<=controls[1].left&&controls[1].right<=controls[2].left};
    }));
    assert.equal(layout.length,2);
    assert(layout.every(row=>row.sameRow&&row.ordered));
    assert.equal(layout[0].color,layout[1].color);
    for(const width of [390,641,671]){
      await page.setViewportSize({width,height:844});
      const overflow=await page.locator("#themes-view").evaluate(view=>[...view.querySelectorAll("*")]
        .filter(element=>element.getBoundingClientRect().right>innerWidth+1)
        .map(element=>element.className||element.id||element.tagName));
      assert.deepEqual(overflow,[],width+"px");
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    }
    await themeHeaders.first().getByRole("link",{name:"X投稿",exact:true}).click();
    await page.locator(".x-theme-focus").getByRole("heading",{name:"隔離試験の固定版",exact:true}).waitFor();
  }finally{
    await browser?.close();
    python.kill();
  }
});
