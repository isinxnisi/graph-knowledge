"use strict";

const xDesk = {environment:"production", accountId:"", tab:"planned", offset:0, themeId:"", serial:0};
const xTabs = [["planned","予定"],["draft","下書き"],["posted","投稿済み"],["issues","要対応"]];
const xStates = {draft:"下書き",scheduled:"予約済み",checking:"送信前の確認中",sending:"送信結果を確認中",
  uncertain:"投稿結果を確認中",posted:"投稿済み",blocked:"要対応",expired:"期限切れ",cancelled:"取消済み",
  queued:"生成待ち",generating:"生成中",delivery:"VPSの受領を確認中",delivery_hold:"受領の再確認が必要",
  saved:"VPSで受領済み",failed:"生成・配送の要確認"};
const xReasons = {
  VIDEO_UNKNOWN:"YouTubeの照合設定・接続を確認",VIDEO_INELIGIBLE:"YouTubeで処理済みの公開動画か確認",
  THEME_UNKNOWN:"公開テーマの読み取り接続を確認",THEME_UNPUBLISHED:"正式テーマと固定版の公開状態を確認",
  EVIDENCE:"根拠を見直して再生成",RECONNECT:"接続ページから同じアカウントで再接続",
  REFRESHING:"Xの接続を更新中",auth:"同じXアカウントで再接続",permission:"Xアプリの権限を確認",
  credits:"X Developer Consoleのクレジット・支出上限を確認",text:"本文と加重文字数を確認",
  POST_TEXT:"本文と加重文字数を確認",communication:"通信状態を確認",rate:"Xの送信制限で待機",
  limit:"件数または概算予算の上限に到達",interval:"投稿間隔の下限に到達",
  missed_slot:"投稿枠を経過",paused:"自動投稿を停止中",excluded:"テーマを対象から除外",
  result_unknown:"Xで投稿を特定できたら投稿IDを入力",ambiguous_result:"候補が複数あります。Xで対象の投稿IDを確認",
  consecutive_theme:"直前と同じテーマです。次の別テーマを待機",replaced:"切り口を変えた案に置き換え",operator:"取消を受領",
};
const xMetricStates = {pending:"観測待ち",partial:"一部取得不可",observed:"取得済み",permission:"権限・接続を確認",
  not_observed:"観測期限を経過",missing:"対象を取得できません",credits:"Xクレジットを確認",unavailable:"指標を取得できません"};
const xMoney = cents=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(cents/100);
const xDate = raw=>raw?new Date(raw).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo",dateStyle:"medium",timeStyle:"short"})+" JST":"—";
const xLocalInput = raw=>raw?new Date(Date.parse(raw)+9*3600000).toISOString().slice(0,16):"";
const xPost = data=>api("/api/x-posts",{environment:xDesk.environment,...data});
const xOperation = ()=>crypto.randomUUID();
function xField(parent, label, value, type="text"){
  return publishInput(parent,label,label,value,type);
}
function xMutation(label,action,payload,version,style){
  let operationId=xOperation(), previous="";
  const {environment,accountId}=xDesk;
  return publishingButton(label,async()=>{
    if(environment!==xDesk.environment||accountId!==xDesk.accountId)throw new Error("表示中の環境・アカウントを読み直してください。");
    const fields=payload(), packed=JSON.stringify(fields);
    if(previous&&previous!==packed)operationId=xOperation();
    previous=packed;
    const result=await xPost({action,operationId,accountId,environment,...fields});
    await refreshXDesk(version);
    notify(result.inFlight?"操作を受領しました。送信開始済みの投稿は結果を確認します。":
      action==="generate"?"生成依頼を受け付けました。":"VPSで操作を受領しました。");
  },style);
}
async function openXPosts(hash,version){
  xDesk.themeId=hash.startsWith("#x-posts/theme/")?decodeURIComponent(hash.slice("#x-posts/theme/".length)):"";
  xDesk.offset=0;
  if(xDesk.themeId)xDesk.tab="planned";
  view("x-posts");
  document.title="X投稿 | Plunode 映像制作室";
  await refreshXDesk(version);
}
async function refreshXDesk(version){
  const serial=++xDesk.serial;
  const q=new URLSearchParams(xDesk);
  for(const key of ["serial","themeId","accountId"])if(key==="serial"||!q.get(key))q.delete(key);
  const data=await api("/api/x-posts?"+q);
  if(version!==state.routeVersion||serial!==xDesk.serial)return;
  renderXDesk(data,version);
  if(data.remote?.account)void refreshXOverview(q,data.remote,version,serial);
}
async function refreshXOverview(query,remote,version,serial){
  const load=async tab=>{
    if(query.get("tab")===tab&&Number(query.get("offset"))===0)return remote.posts;
    const target=new URLSearchParams(query);
    target.set("accountId",remote.account.id); target.set("tab",tab); target.set("offset","0");
    const response=await api("/api/x-posts?"+target);
    return response.remote?.posts??null;
  };
  try{
    const [posted,issues]=await Promise.all([load("posted"),load("issues")]);
    if(version!==state.routeVersion||serial!==xDesk.serial)return;
    const overview=$("x-post-overview");
    if(!overview)return;
    const last=posted?.[0];
    const issue=issues?.find(post=>["uncertain","blocked","expired"].includes(post.state));
    overview.append(node("h3","直近の投稿結果"),
      node("p",last?xDate(last.posted_at)+" · "+last.title:posted?"投稿済みの履歴はありません。":"結果を取得できません。"));
    if(last?.xUrl)overview.append(externalLink(last.xUrl,"Xで直近の投稿を見る"));
    if(issue){
      overview.append(node("p","要対応 · "+issue.title+" · "+(xReasons[issue.reason]||xStates[issue.state])),
        publishingButton("要対応を開く",async()=>{xDesk.tab="issues";xDesk.offset=0;await refreshXDesk(version);}));
    }
  }catch{
    if(version===state.routeVersion&&serial===xDesk.serial)
      $("x-post-overview")?.append(node("p","直近の投稿結果を取得できません。","subtle"));
  }
}
function renderXDesk(data,version){
  const desk=$("x-posts-desk"), remote=data.remote, account=remote?.account;
  const environment=xDesk.environment;
  desk.replaceChildren();
  const top=node("div",null,"x-controls");
  publishSelect(top,"環境","environment",[["production","正式"],["beta","β"]],xDesk.environment).onchange=async event=>{
    xDesk.environment=event.target.value; xDesk.accountId=""; xDesk.offset=0;
    await refreshXDesk(version).catch(e=>notify(e.message,true));
  };
  if(account){
    xDesk.accountId=account.id;
    publishSelect(top,"Xアカウント","account",remote.accounts.map(item=>[item.id,"@"+item.username]),account.id).onchange=async event=>{
      xDesk.accountId=event.target.value; xDesk.offset=0;
      await refreshXDesk(version).catch(e=>notify(e.message,true));
    };
  }else xDesk.accountId="";
  top.append(publishingButton("状態を更新",()=>refreshXDesk(version)));
  desk.append(top);
  if(xDesk.themeId){
    const link=node("a","全テーマのX投稿","text-link"); link.href="#x-posts";
    desk.append(node("p","テーマ別の予定・履歴"),link);
  }
  const connection=node("details",null,"x-panel");
  connection.open=!data.local.configured||!!data.connectionError||!account;
  connection.append(node("summary","接続と補充"));
  const setup=node("div",null,"x-controls");
  const key=xField(setup,"制作室の接続キー","","password");
  key.autocomplete="new-password";
  const replenish=publishCheck(setup,"制作室の起動中に候補を自動補充","replenish",data.local.replenish);
  setup.append(publishingButton("制作室の設定を保存",async()=>{
    await xPost({action:"configure",environment,secret:key.value.trim(),replenish:replenish.checked});
    await refreshXDesk(version);
  }));
  connection.append(setup,node("p","Callback URL"),node("code",data.callback),node("p"),
    externalLink(data.operatorUrl,"VPSでXアカウントを接続・緊急停止"));
  desk.append(connection);
  if(data.connectionError)desk.append(node("p",data.connectionError,"error"));
  if(!account){
    desk.append(node("p","接続したXアカウントはここに表示されます。"));
    return;
  }
  const health=remote.health, online=health&&Date.now()-Date.parse(health.checked_at)<150000;
  const mode=remote.globalPaused?"全体停止中":account.paused?"停止中":account.mode==="auto"?"自動投稿中":"下書きのみ";
  const header=node("section",null,"x-panel");
  header.append(node("h2","@"+account.username+" · "+mode));
  const controls=node("div",null,"x-controls");
  controls.append(xMutation(account.paused?"再開":"自動投稿を停止","pause",()=>({paused:!account.paused}),version,"primary small"));
  controls.append(xMutation(remote.globalPaused?"全体停止を解除":"全アカウントの自動投稿を停止","global-pause",
    ()=>({paused:!remote.globalPaused}),version));
  if(account.reconnect)controls.append(externalLink(data.operatorUrl,"同じアカウントで再接続"));
  header.append(controls);
  const reserved=remote.schedule.filter(post=>["scheduled","checking"].includes(post.state));
  const days=new Set(reserved.map(post=>xLocalInput(post.scheduled_at).slice(0,10)));
  const next=reserved[0];
  header.append(node("p","予約残数 "+reserved.length+"件・"+days.size+"日分"+
    (reserved.length<Math.min(account.settings.daily,account.settings.times.length)*account.settings.horizon?" · 補充待ち":"")));
  if(next)header.append(node("h3","次の投稿 · "+xDate(next.scheduled_at)),node("p",next.title),node("p",next.text,"x-copy"));
  const running=data.local.runs.find(r=>["generating","queued","delivery","delivery_hold"].includes(r.state));
  header.append(node("p","生成側 "+(running?xStates[running.state]:data.local.replenish?"自動補充待機":"手動生成")+
    " · 送信側 "+(health?.problem?"要確認":online?"稼働中":"未接続・停止")+
    " · 最終同期 "+xDate(remote.syncedAt),"subtle"));
  if(data.local.problem||health?.problem||account.reconnect)
    header.append(node("p",data.local.problem|| (health?.problem?"VPSのワーカーとDBの状態を確認してください。":"Xの接続を確認してください。"),"error"));
  const overview=node("div"); overview.id="x-post-overview";
  header.append(overview);
  desk.append(header,xSettings(remote,version));
  const generate=node("details",null,"x-panel");
  generate.append(node("summary","投稿案を生成"));
  const form=node("div",null,"x-controls"), theme=xField(form,"テーマID（空欄は公開動画から選択）",xDesk.themeId);
  const language=publishSelect(form,"投稿言語","language",account.settings.languages.map(lang=>[lang,languageName[lang]]));
  const target=publishSelect(form,"リンク先","target",[["theme","テーマの固定版"],["video","公開動画"]]);
  form.append(xMutation("案を生成","generate",()=>({themeId:theme.value.trim(),language:language.value,linkKind:target.value}),version));
  if(xDesk.themeId){
    const excluded=remote.excluded.includes(xDesk.themeId);
    form.append(xMutation(excluded?"このテーマの対象除外を解除":"このテーマを対象外にする","exclude",
      ()=>({themeId:xDesk.themeId,excluded:!excluded}),version));
  }
  generate.append(form);
  desk.append(generate);
  const nav=node("nav",null,"x-controls");
  nav.setAttribute("aria-label","X投稿の一覧");
  for(const [id,label] of xTabs){
    const button=publishingButton(label,async()=>{
      xDesk.tab=id; xDesk.offset=0; await refreshXDesk(version);
    });
    button.setAttribute("aria-pressed",String(xDesk.tab===id));
    nav.append(button);
  }
  desk.append(nav);
  if(!remote.posts.length)desk.append(node("p",xDesk.tab==="planned"?"表示する予約はありません。":"該当する投稿はありません。","subtle"));
  for(const post of remote.posts)desk.append(xCard(post,remote,version));
  if(xDesk.offset||remote.more){
    const paging=node("div",null,"x-controls");
    if(xDesk.offset)paging.append(publishingButton("前の30件",async()=>{xDesk.offset-=30; await refreshXDesk(version);}));
    if(remote.more)paging.append(publishingButton("次の30件",async()=>{xDesk.offset+=30; await refreshXDesk(version);}));
    desk.append(paging);
  }
  if(data.local.runs.length)desk.append(xGeneration(data.local.runs,version));
  desk.append(xCohorts(remote));
  clearTimeout(state.poll);
  if(running&&running.state!=="delivery_hold")state.poll=setTimeout(()=>{
    if(!desk.contains(document.activeElement)||document.activeElement.tagName==="SUMMARY")
      refreshXDesk(version).catch(e=>notify(e.message,true));
  },4000);
}
function xSettings(remote,version){
  const {account,pricing,usage}=remote, s=account.settings;
  const panel=node("details",null,"x-panel");
  panel.append(node("summary","頻度・費用・動作設定"));
  const form=node("div",null,"x-controls");
  const mode=publishSelect(form,"動作","mode",[["draft","下書きのみ"],["auto","自動投稿"]],account.mode);
  const times=xField(form,"投稿時刻（JST、空白区切り）",s.times.join(" "));
  const daily=xField(form,"1日の上限",s.daily,"number"), monthly=xField(form,"月間投稿の上限",s.monthly,"number");
  const horizon=xField(form,"先何日分まで補充",s.horizon,"number"), interval=xField(form,"投稿間隔の下限（分）",s.intervalMinutes,"number");
  const budget=xField(form,"投稿作成の月間概算上限（USD）",(s.budgetCents/100).toFixed(2),"number");
  budget.step="0.01";
  const ja=publishCheck(form,"日本語","ja",s.languages.includes("ja")),en=publishCheck(form,"英語","en",s.languages.includes("en"));
  const estimate=node("p");
  const updated=()=>{estimate.textContent="投稿作成の月額見込み（30日、URL付き） "+
    xMoney(pricing.perPostCents*Math.max(0,Math.min(Number(daily.value)*30, times.value.trim().split(/\s+/).filter(Boolean).length*30,
      Number(monthly.value),Math.floor(Number(budget.value)*100/pricing.perPostCents))))+"。時刻の初期例は09:00・20:00 JST。";};
  form.addEventListener("input",updated); updated();
  form.append(xMutation("VPSへ設定を保存","settings",()=>({version:account.version,mode:mode.value,settings:{
    times:times.value.trim().split(/\s+/),daily:Number(daily.value),monthly:Number(monthly.value),horizon:Number(horizon.value),
    intervalMinutes:Number(interval.value),budgetCents:Math.round(Number(budget.value)*100),
    languages:[ja.checked&&"ja",en.checked&&"en"].filter(Boolean)}}),version));
  panel.append(form,estimate,node("p","設定を保存すると将来の予約を新しい枠へ割り当て直します。下書きのみでは下書きへ戻ります。"),
    node("p","当月のX投稿作成 "+usage.writes+"試行・"+usage.writes_confirmed+"件確認済み。送信試行分の概算 "+xMoney(usage.estimated_cents)+"。"),
    node("p","当月の指標・照合読取 "+usage.reads+"回・"+usage.reads_confirmed+"回成功。請求額はX Developer Consoleを参照。"),
    node("p","文章生成の利用量は生成履歴に表示。料金確認日 "+pricing.checkedAt+"。"),
    externalLink(pricing.url,"X APIの公式料金"));
  return panel;
}
function xCard(post,remote,version){
  const card=node("article",null,"x-panel x-card");
  card.append(node("h3",post.title+" · "+(xStates[post.state]||post.state)),
    node("p",post.text,"x-copy"),
    node("p",xDate(post.posted_at||post.scheduled_at)+" · "+post.length+"/280 · "+languageName[post.language],"subtle"));
  if(post.reason)card.append(node("p",xReasons[post.reason]||"状態を更新して履歴を確認してください。"));
  if(post.xUrl)card.append(externalLink(post.xUrl,"Xで投稿を見る"));
  const payload={postId:post.id,version:post.version};
  const editables=["draft","scheduled","checking","blocked"];
  if(editables.includes(post.state)){
    const edit=node("details",null,"x-panel"), form=node("div",null,"x-controls");
    edit.append(node("summary","本文・日時を変更"));
    const text=node("textarea"); text.value=post.body; text.rows=5; text.maxLength=1500;
    publishField(edit,"本文","body",text);
    const count=node("p",post.length+"/280");
    count.setAttribute("aria-live","polite");
    let timer,seq=0;
    const check=async()=>{
      const own=++seq;
      try{
        const result=await xPost({action:"count",body:text.value,themeId:post.theme_id,themeRevision:post.theme_revision,
          language:post.language,videoId:post.video_id,linkKind:post.link.includes("youtube.com/watch")?"video":"theme"});
        if(own===seq)count.textContent=result.length+"/280"+(result.valid?"":" · 加重文字数、追加URL・メンションを確認");
      }catch{if(own===seq)count.textContent="文字数をVPSで確認できません。";}
    };
    text.oninput=()=>{clearTimeout(timer); timer=setTimeout(check,450);};
    edit.append(count,externalLink(post.link,"投稿先リンクを確認"));
    const scheduled=xField(form,"予定日時（JST）",xLocalInput(post.scheduled_at),"datetime-local");
    scheduled.disabled=remote.account.mode!=="auto";
    form.append(xMutation("本文・日時を保存","edit",()=>({...payload,body:text.value,
      ...(scheduled.value&&!scheduled.disabled?{scheduledAt:new Date(scheduled.value+":00+09:00").toISOString()}:{}),
    }),version));
    edit.append(form);
    const controls=node("div",null,"x-controls");
    controls.append(xMutation("切り口を変えて再生成","generate",()=>({themeId:post.theme_id,language:post.language,
      linkKind:post.link.includes("youtube.com/watch")?"video":"theme",replace:payload}),version),
      xMutation("この候補を取消","cancel",()=>payload,version));
    card.append(edit,controls);
  }
  if(post.state==="uncertain"){
    const recover=node("div",null,"x-controls");
    const id=xField(recover,"Xの投稿ID","");
    id.inputMode="numeric";
    recover.append(xMutation("投稿IDで照合","reconcile",()=>({...payload,xId:id.value.trim()}),version));
    card.append(recover);
  }
  for(const observation of post.observations){
    const metrics=observation.metrics??{};
    const values=[["表示",metrics.impressions],["いいね",metrics.likes],["リポスト",metrics.reposts],["返信",metrics.replies],["URLクリック",metrics.urlClicks]];
    card.append(node("p",(observation.hours===24?"24時間":"7日")+"の観測 · "+xMetricStates[observation.status]+
      (observation.sampled_at?" · "+xDate(observation.sampled_at)+"（"+(observation.elapsed_seconds/3600).toFixed(1)+"時間後）":"")+
      " · "+values.map(([label,value])=>label+" "+(value??"未取得")).join("、")));
  }
  const evidence=node("details");
  evidence.append(node("summary","根拠と生成記録"),node("p",post.fact));
  for(const ref of post.evidence){
    const item=node("div");
    item.append(externalLink(ref.url,ref.locator||"出典を開く"),node("blockquote",ref.excerpt),
      node("p",ref.recordId+" 第"+ref.recordRevision+"版 · "+ref.sourceId+" 第"+ref.sourceRevision+"版","subtle"));
    evidence.append(item);
  }
  const gen=post.generation;
  if(gen)evidence.append(node("p",gen.model+" ／ 中 · "+(gen.usage?JSON.stringify(gen.usage):"利用量未取得")),node("pre",gen.output));
  card.append(evidence);
  return card;
}
function xGeneration(runs,version){
  const panel=node("details",null,"x-panel");
  panel.append(node("summary","生成・配送履歴"));
  for(const run of runs){
    const row=node("div",null,"x-log");
    row.append(node("p",xDate(run.created*1000)+" · "+xStates[run.state]+(run.reason?" · "+run.reason:"")));
    if(run.generation)row.append(node("p",run.generation.model+" ／ 中 · "+(run.generation.usage?JSON.stringify(run.generation.usage):"利用量未取得"),"subtle"));
    if(run.state==="delivery_hold")row.append(publishingButton("同じ操作IDで受領を確認",async()=>{
      await xPost({action:"retry-delivery",operationId:run.id});
      await refreshXDesk(version);
    }));
    panel.append(row);
  }
  return panel;
}
function xCohorts(remote){
  const panel=node("details",null,"x-panel");
  panel.append(node("summary","投稿後24時間の反応と表示回数"));
  panel.append(node("p","この機能で管理した投稿を投稿日（JST）別に集計します。反応はいいね・リポスト・返信の合計です。"));
  for(const day of remote.cohorts){
    panel.append(node("p",day.day+" · 投稿 "+day.posts+"件 · 表示回数合計 "+(day.impressions??"未取得")+
      "（観測 "+day.observed+"件） · 1件あたり反応 平均 "+(day.reaction_mean?.toFixed(1)??"未取得")+
      "、中央値 "+(day.reaction_median??"未取得")+"（観測 "+day.reaction_samples+"件）"));
  }
  return panel;
}
