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
from urllib.parse import urlencode, urlsplit

id = "1869472122270123456"
when = (datetime.now(timezone.utc).replace(second=0,microsecond=0)+timedelta(days=1)).isoformat()
account = {"id": id, "username":"plunode_isolated", "paused":False, "buffer_ready":True, "version":1, "mode":"auto",
           "settings":{"languages":["ja"],"times":["09:00","20:00"],"daily":2,"monthly":62,
                       "budgetCents":1240,"horizon":7,"intervalMinutes":180}}
post = {"id":"729a1e2d-f4be-495b-9bd2-337ef91de9b4","version":1,"theme_id":"theme:sample","theme_revision":7,
        "title":"隔離試験の固定版","body":"条件Aで結果が変わった。","link":"https://plunode.net/t/theme%3Asample?krev=7",
        "language":"ja","state":"scheduled","scheduled_at":when,"posted_at":None,"reason":None,
        "length":46,"video_id":"abcdefghijk","fact":"条件A限定","evidence":[],"observations":[]}
accepted = {**post, "id":"dcbbb5a3-3f32-4341-990f-caa43e79dbdc","title":"Buffer連携の隔離検証",
            "state":"accepted","provider":"buffer","buffer_id":"mock-post-a","buffer_status":"sending","buffer_actions":[],
            "text":"Bufferへ渡した投稿"}
excluded = []
control = {"paused": False}
def read(env, query):
    tab = query.get("tab")
    upcoming = [post] if post["state"] == "scheduled" else []
    visible = upcoming + [accepted] if tab == "planned" else [post] if tab == "issues" and post["state"] == "cancelled" else []
    post["text"] = post["body"] + "\n\n" + post["link"]
    return {"remote":{"globalPaused":control["paused"],"account":account,"accounts":[account],"schedule":upcoming,"posts":visible,"excluded":excluded,
                      "health":{"checked_at":datetime.now(timezone.utc).isoformat()},"syncedAt":datetime.now(timezone.utc).isoformat(),
                      "buffer":{"target":{"organization_name":"隔離組織","handle":"plunode_isolated"},
                                "freeRequests":1000,"requestLimit":800,"freeQueue":10,"usage":{"writes":0,"reads":0},
                                "url":"https://developers.buffer.com/guides/api-limits.html"}},
            "local":{"configured":True,"replenish":False,"runs":[]},"operatorUrl":"https://plunode.net/operations/x-posts",
            }
def action(env,data):
    verb=data["action"]
    if verb=="global-pause": control["paused"]=data["paused"]
    if verb=="pause": account["paused"]=data["paused"]
    if verb=="settings": account["settings"]=data["settings"]
    if verb=="edit": post["body"]=data["body"]; post["scheduled_at"]=data["scheduledAt"]
    if verb=="cancel": post["state"]="cancelled"; post["reason"]="operator"
    if verb=="count": return {"length":57,"valid":True}
    if verb=="exclude":
        if data["excluded"]: excluded.append(data["themeId"])
        else: excluded.remove(data["themeId"])
    return {"ok":True}
server = ThreadingHTTPServer(("127.0.0.1",0), Handler)
server.ledger = None
server.access = None
server.x_posting = SimpleNamespace(read=read,action=action)
print("http://127.0.0.1:"+str(server.server_port), flush=True)
server.serve_forever()
`;

test("X投稿はPCとスマホで設定・編集・停止・取消が操作できる", {timeout:60_000},async()=>{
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
    await page.route("**/api/models",route=>route.fulfill({json:{items:[],authorItems:[]}}));
    await page.route("**/api/cases",route=>route.fulfill({json:{items:[]}}));
    await page.goto(root+"/#x-posts");
    const heading=page.getByRole("heading",{name:"@plunode_isolated · 自動投稿中"});
    await heading.waitFor();
    await page.getByText("Buffer投稿先 隔離組織 · @plunode_isolated",{exact:true}).waitFor();
    await page.getByRole("heading",{name:"Buffer連携の隔離検証 · Bufferで公開処理中"}).waitFor();
    await page.getByRole("heading",{name:"直近の投稿結果"}).waitFor();
    await page.getByText("頻度・利用枠・動作設定",{exact:true}).click();
    await page.getByLabel("1日の上限",{exact:true}).fill("1");
    await page.getByRole("button",{name:"VPSへ設定を保存"}).click();
    await page.getByText("VPSで操作を受領しました。",{exact:true}).waitFor();
    await page.getByText("頻度・利用枠・動作設定",{exact:true}).click();
    assert.equal(await page.getByLabel("1日の上限",{exact:true}).inputValue(),"1");
    await page.setViewportSize({width:390,height:844});
    await page.getByRole("button",{name:"全アカウントの自動投稿を停止"}).click();
    await page.getByRole("heading",{name:"@plunode_isolated · 全体停止中"}).waitFor();
    await page.getByRole("button",{name:"全体停止を解除"}).click();
    await heading.waitFor();
    await page.getByRole("button",{name:"自動投稿を停止",exact:true}).click();
    await page.getByRole("heading",{name:"@plunode_isolated · 停止中"}).waitFor();
    await page.getByRole("button",{name:"再開",exact:true}).click();
    await heading.waitFor();
    await page.getByText("本文・日時を変更",{exact:true}).click();
    await page.getByLabel("本文",{exact:true}).fill("編集した新しい本文です。");
    await page.getByText("57/280",{exact:true}).waitFor();
    await page.getByLabel("予定日時（JST）",{exact:true}).fill("2027-01-20T20:00");
    await page.getByRole("button",{name:"本文・日時を保存"}).click();
    await page.locator(".x-card").getByText("編集した新しい本文です。",{exact:false}).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
    await page.getByRole("button",{name:"この候補を取消"}).click();
    await page.getByRole("heading",{name:"隔離試験の固定版 · 予約済み"}).waitFor({state:"hidden"});
    await page.getByRole("button",{name:"要対応",exact:true}).click();
    await page.getByRole("heading",{name:"隔離試験の固定版 · 取消済み"}).waitFor();
    await page.goto(root+"/#x-posts/theme/theme%3Asample");
    await page.getByText("投稿案を生成",{exact:true}).click();
    await page.getByRole("button",{name:"このテーマを対象外にする"}).click();
    await page.getByText("投稿案を生成",{exact:true}).click();
    await page.getByRole("button",{name:"このテーマの対象除外を解除"}).click();
  }finally{
    await browser?.close();
    python.kill();
  }
});
