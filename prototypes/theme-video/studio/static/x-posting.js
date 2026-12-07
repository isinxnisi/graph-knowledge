"use strict";

const xDesk = {environment:"production", accountId:"", tab:"draft", offset:0, themeId:"", serial:0};
let xModelCatalogue = null;
let xMaterialMode = "standard";
let xLinkKind = "theme";
let xDraftLanguage = "";
let xThemeSearch = "";
let xPublishedVideos = null;
const xPreviewThemeKey = "plunode-x-preview-theme";
let xPreviewTheme = "dark";
try {
  if(localStorage.getItem(xPreviewThemeKey)==="light")xPreviewTheme="light";
}catch{}
const xTabs = [["draft","下書き"],["adopted","採用済み"],["planned","予定"],["posted","投稿済み"],["issues","要対応"]];
const xStates = {draft:"下書き",scheduled:"予約済み",checking:"送信前の確認中",sending:"送信結果を確認中",
  uncertain:"投稿結果を確認中",accepted:"Buffer受付済み",posted:"投稿済み",blocked:"要対応",expired:"期限切れ",cancelled:"取消済み",
  queued:"生成待ち",generating:"生成中",delivery:"VPSの受領を確認中",delivery_hold:"受領の再確認が必要",
  saved:"VPSで受領済み",review:"推敲案を比較できます",failed:"生成・配送の要確認"};
const xReasons = {
  VIDEO_UNKNOWN:"YouTubeの照合設定・接続を確認",VIDEO_INELIGIBLE:"YouTubeで処理済みの公開動画か確認",
  THEME_LINK_UNPUBLISHED:"リンク先の固定版が投稿と同じ言語で公開されていません",
  THEME_UNKNOWN:"公開テーマの読み取り接続を確認",THEME_UNPUBLISHED:"正式テーマと固定版の公開状態を確認",
  EVIDENCE:"根拠を見直して再生成",DESTINATION_LANGUAGE:"投稿先と同じ言語の公開動画から生成",BUFFER_CONFIG:"VPSでBufferの投稿先を確認",
  BUFFER_ACCESS:"Buffer個人APIキー・権限を確認",BUFFER_DESTINATION:"設定した組織・チャンネル・Xアカウントを確認",
  BUFFER_RATE:"BufferのAPI利用枠で待機",BUFFER_QUEUE_LIMIT:"Bufferの同時予約枠や投稿上限を確認",
  BUFFER_DISCONNECTED:"BufferでXチャンネルの接続・ロック・停止を確認",
  BUFFER_REJECTED:"Bufferが操作を拒否しました。現在の状態を確認",
  BUFFER_COMMUNICATION:"Bufferとの通信状態を確認",BUFFER_GRAPHQL:"Buffer APIがエラーを返しました",
  BUFFER_MUTATION:"Buffer作成結果を照合中",BUFFER_RESPONSE:"Buffer応答と設定した投稿先を確認",
  BUFFER_APPROVAL:"Bufferで下書き・承認待ちになっています。チャンネル設定を確認",
  BUFFER_PUBLISH_FAILED:"Buffer受付後に公開失敗。Bufferの対象投稿を確認",
  BUFFER_CANCEL_UNAVAILABLE:"Bufferの公開段階では取消できません",
  BUFFER_CANCEL_REJECTED:"Bufferが取消を拒否しました。現在の投稿状態を確認",
  BUFFER_CANCEL_UNKNOWN:"Bufferで取消結果を確認してください",
  POST_TEXT:"本文と加重文字数を確認",limit:"投稿件数の上限に到達",interval:"投稿間隔の下限に到達",
  missed_slot:"投稿枠を経過",paused:"自動投稿を停止中",excluded:"テーマを対象から除外",
  result_unknown:"Bufferで投稿を特定できたら投稿IDを入力",ambiguous_result:"照合候補を絞れません。Bufferで対象の投稿IDを確認",
  consecutive_theme:"直前と同じテーマです。次の別テーマを待機",replaced:"切り口を変えた案に置き換え",operator:"取消を受領",
};
const xMetricStates = {pending:"更新待ち",partial:"一部取得不可",observed:"取得済み",permission:"契約・APIキーの権限で取得不可",
  not_observed:"未取得",unsupported:"対象チャンネルで取得可能な値がありません",missing:"対象を取得できません",
  unavailable:"指標を取得できません"};
const xBufferStatuses = {scheduled:"Buffer受付済み",sending:"Bufferで公開処理中",sent:"X公開を照合中",
  draft:"Bufferで下書き",needs_approval:"Bufferで承認待ち",error:"Bufferで公開失敗",deleted:"Bufferで取消済み"};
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
    if(version!==state.routeVersion||environment!==xDesk.environment||accountId!==xDesk.accountId)return;
    if(action==="generate"){
      if(xDesk.tab==="themes"){xDesk.tab="draft"; xDesk.offset=0;}
      notify(fields.refinement?"推敲を開始しました。元の本文は「本文を保存」まで残ります。":undefined);
      await refreshXDesk(version);
      return;
    }
    if(action==="schedule-adopted"&&xDesk.tab==="adopted"){xDesk.tab="planned"; xDesk.offset=0;}
    await refreshXDesk(version);
    if(action==="schedule-adopted")notify(result.scheduled+"件を予約しました。"+
      (result.remaining?result.remaining+"件は日時未定です。":""));
    else if(action==="adopt")notify(fields.adopted?"採用しました。「採用済み」で日時を指定できます。":"採用を取り消し、下書きに戻しました。");
    else if(action==="schedule")notify(fields.scheduledAt?"投稿日時を予約しました。":"予約を外し、採用済みに戻しました。");
    else notify(result.inFlight?"操作を受領しました。送信開始済みの投稿は結果を確認します。":"VPSで操作を受領しました。");
  },style);
}
async function openXPosts(hash,version){
  const themePrefix="#x-posts/theme/";
  xDesk.themeId=hash.startsWith(themePrefix)?decodeURIComponent(hash.slice(themePrefix.length)):"";
  xDesk.offset=0;
  xDesk.tab=hash==="#x-posts/themes"?"themes":"draft";
  xModelCatalogue=null;
  xPublishedVideos=null;
  view("x-posts");
  document.title="X投稿 | Plunode 映像制作室";
  await refreshXDesk(version);
}
async function refreshXDesk(version){
  const serial=++xDesk.serial;
  const q=new URLSearchParams(xDesk);
  q.delete("serial");
  for(const key of ["themeId","accountId"])if(!q.get(key))q.delete(key);
  if(xDesk.tab==="themes")q.set("tab","draft");
  const [data,models,publication]=await Promise.all([
    api("/api/x-posts?"+q),
    xModelCatalogue||api("/api/x-posts?models=1").catch(()=>null),
    xPublishedVideos||api("/api/publication/status").then(value=>value.youtube).catch(()=>null),
  ]);
  if(version!==state.routeVersion||serial!==xDesk.serial)return;
  if(["draft","themes"].includes(xDesk.tab)&&data.remote?.adoptionEnabled&&data.remote.adoptedCount){
    q.set("tab","adopted");
    q.set("accountId",data.remote.account.id);
    q.delete("offset");
    const adopted=await api("/api/x-posts?"+q).catch(()=>null);
    if(version!==state.routeVersion||serial!==xDesk.serial)return;
    if(adopted?.remote?.account?.id===data.remote.account.id)data.adopted=adopted.remote;
    else data.adoptedProblem=adopted?.connectionError||"採用済みの案を読み込めませんでした。";
  }
  xModelCatalogue=models;
  xPublishedVideos=publication;
  renderXDesk(data,version);
}
function xThemeLink(id,label){
  const link=node("a",label,"text-link");
  link.href="#x-posts/theme/"+encodeURIComponent(id);
  return link;
}
function xThemeRows(remote,posts){
  const account=remote.account;
  const languages=account.buffer_language?[account.buffer_language]:account.settings.languages;
  const rows=new Map();
  for(const video of xPublishedVideos??[]){
    if(!video.themeId||!video.videoId||video.status!=="ready"||video.privacy!=="public"||!languages.includes(video.lang))continue;
    if(!rows.has(video.themeId))rows.set(video.themeId,{
      id:video.themeId,title:video.themeTitle||video.title||video.themeId,video:true,
    });
  }
  for(const post of new Map([...posts,...remote.schedule].map(item=>[item.id,item])).values()){
    if(!post.theme_id)continue;
    const row=rows.get(post.theme_id)??{id:post.theme_id,title:post.theme_id,video:false};
    row.title=post.title||row.title;
    const state=post.state==="draft"?(post.adopted_at?"adopted":"draft"):
      ["scheduled","checking"].includes(post.state)?"planned":post.state;
    row[state]=(row[state]??0)+1;
    rows.set(post.theme_id,row);
  }
  const counts=new Map(remote.inventory.map(row=>[row.theme_id,row.count]));
  const excluded=new Set(remote.excluded);
  return [...rows.values()].map(row=>({...row,excluded:excluded.has(row.id),count:counts.get(row.id)??0}))
    .sort((a,b)=>Number(a.excluded)-Number(b.excluded)||b.count-a.count||a.title.localeCompare(b.title,"ja"));
}
function xThemeCompletion(themeId,title,completed,version){
  const {accountId,environment}=xDesk;
  const label=node("label",null,"x-theme-check");
  const input=node("input");
  input.type="checkbox";
  input.checked=completed;
  input.setAttribute("aria-label","「"+title+"」の下書き完了");
  label.append(input,node("span","下書き完了"));
  input.onchange=async()=>{
    if(version!==state.routeVersion||environment!==xDesk.environment||accountId!==xDesk.accountId)return;
    input.disabled=true;
    try{
      await xPost({action:"complete-theme",accountId,themeId,title,completed:input.checked});
      if(version===state.routeVersion&&environment===xDesk.environment&&accountId===xDesk.accountId){
        await refreshXDesk(version);
      }
    }catch(error){
      input.checked=completed;
      notify(error.message,true);
    }finally{input.disabled=false;}
  };
  return label;
}
function xThemeFolder(kind,title,content,opened){
  const section=node("details",null,"x-"+kind+"-themes x-theme-folder");
  section.id="x-"+kind+"-themes-"+xDesk.environment+"-"+xDesk.accountId+(xDesk.themeId?"-focus":"");
  section.open=opened.has(section.id);
  section.append(node("summary",title+" "+content.childElementCount+"テーマ","x-group-heading"),content);
  return section;
}
function xThemeStatus(row){
  const states=[["draft","下書き"],["adopted","採用済み"],["planned","予定"],
    ["sending","送信中"],["accepted","Buffer受付済み"],["posted","投稿済み"]];
  const labels=states.filter(([key])=>row[key]&&(key!=="draft"||!row.draftDone)).map(([key,label])=>label+" "+row[key]);
  if(row.draftDone)labels.unshift("下書き完了");
  if(row.excluded)labels.unshift("対象外");
  return labels.join(" · ")||((row.count||!row.video)?"履歴あり":"未生成");
}
function xThemeList(rows){
  const section=node("section",null,"x-list x-theme-catalog");
  const toolbar=node("div",null,"x-toolbar");
  const search=xField(toolbar,"テーマ名で絞り込み","","search");
  search.value=xThemeSearch;
  const table=node("ul",null,"x-theme-list");
  const empty=node("p",null,"subtle");
  const result=node("span",null,"subtle");
  result.setAttribute("aria-live","polite");
  toolbar.append(result,node("span","案・履歴","subtle x-count-heading"));
  section.append(toolbar,table,empty);
  const render=()=>{
    const keyword=xThemeSearch.trim().toLocaleLowerCase("ja");
    const found=rows.filter(row=>row.title.toLocaleLowerCase("ja").includes(keyword));
    table.replaceChildren(...found.map(row=>{
      const item=node("li",null,"x-theme-line");
      item.append(xThemeLink(row.id,row.title),node("span",xThemeStatus(row),"subtle x-theme-status"),
        node("span",row.count?row.count+"件":"0件","x-theme-count"));
      item.lastChild.title="投稿案・履歴の件数";
      return item;
    }));
    result.textContent=found.length+"テーマ";
    empty.hidden=found.length>0;
    empty.textContent=rows.length?"該当するテーマはありません。":xPublishedVideos?
      "公開動画があるテーマはありません。":"公開動画の一覧を取得できません。";
  };
  search.oninput=()=>{xThemeSearch=search.value; render();};
  render();
  return section;
}
function renderXDesk(data,version){
  const desk=$("x-posts-desk");
  const remote=data.remote&&{...data.remote,englishAdaptationEnabled:data.local.englishAdaptationEnabled===true,
    refinementEnabled:data.local.refinementEnabled===true};
  const account=remote?.account;
  const environment=xDesk.environment;
  if(xDesk.tab==="adopted"&&!remote?.adoptionEnabled){
    xDesk.tab="draft"; xDesk.offset=0;
    void refreshXDesk(version).catch(error=>notify(error.message,true));
    return;
  }
  const opened=new Set([...desk.querySelectorAll("details[open][id]")].map(item=>item.id));
  const closedDrafts=new Set([...desk.querySelectorAll(".x-draft-group:not([open])")].map(item=>item.id));
  xLinkObserver.disconnect();
  desk.replaceChildren();
  const top=node("div",null,"x-toolbar");
  publishSelect(top,"環境","environment",[["production","正式"],["beta","β"]],environment).onchange=async event=>{
    xDesk.environment=event.target.value; xDesk.accountId=""; xDesk.offset=0;
    await refreshXDesk(version).catch(e=>notify(e.message,true));
  };
  xDesk.accountId=account?.id||"";
  const destinations=(remote?.buffer?.destinations||[]).filter(item=>item.language);
  const legacy=(remote?.accounts||[]).filter(item=>!destinations.some(destination=>destination.accountId===item.id));
  const switchAccount=async event=>{
    xDesk.accountId=event.target.value; xDesk.offset=0;
    await refreshXDesk(version).catch(e=>notify(e.message,true));
  };
  if(destinations.length)top.append(xDestinationPicker(destinations,remote,account,version));
  if(legacy.length){
    const choices=legacy.map(item=>[item.id,"@"+item.username]);
    if(destinations.length)choices.unshift(["","履歴を選択"]);
    const selected=legacy.some(item=>item.id===account?.id)?account.id:"";
    publishSelect(top,destinations.length?"履歴のアカウント":"Xアカウント","account",choices,selected).onchange=switchAccount;
  }
  top.append(publishingButton("更新",()=>{xPublishedVideos=null; xLinkCards.clear(); return refreshXDesk(version);}));
  desk.append(top);

  const setup=node("details",null,"x-options");
  setup.id="x-desk-settings";
  setup.open=opened.has(setup.id)||!data.local.configured||!!data.connectionError||!account;
  setup.append(node("summary","投稿・接続設定"));
  const connection=node("details",null,"x-options");
  connection.id="x-connection-settings";
  connection.open=opened.has(connection.id)||!data.local.configured||!!data.connectionError||!account;
  connection.append(node("summary","接続と補充"));
  const connectionForm=node("div",null,"x-controls");
  const key=xField(connectionForm,"制作室の接続キー","","password");
  key.autocomplete="new-password";
  const replenishEnabled=(account&&data.local.replenishAccounts?.[account.id])??data.local.replenish;
  const replenish=publishCheck(connectionForm,account?"@"+account.username+" の候補を制作室の起動中に自動補充":
    "制作室の起動中に候補を自動補充","replenish",replenishEnabled);
  connectionForm.append(publishingButton("制作室の設定を保存",async()=>{
    await xPost({action:"configure",environment,accountId:account?.id||"",secret:key.value.trim(),replenish:replenish.checked});
    await refreshXDesk(version);
  }));
  connection.append(connectionForm,node("p","Buffer個人APIキーはVPSで設定します。"),
    externalLink(data.operatorUrl,"VPSでBuffer投稿先を確認・緊急停止"));
  setup.append(connection);
  if(data.connectionError)desk.append(node("p",data.connectionError,"error"));
  if(!account){desk.append(node("p","接続したXアカウントがありません。","subtle"),setup);return;}

  const health=remote.health, online=health&&Date.now()-Date.parse(health.checked_at)<150000;
  const accountRuns=data.local.runs.filter(run=>!run.account_id||run.account_id===account.id);
  const latest=accountRuns[0];
  const running=accountRuns.find(run=>["generating","queued","delivery","delivery_hold"].includes(run.state));
  const reserved=remote.schedule.filter(post=>["scheduled","checking"].includes(post.state));
  const next=reserved[0];
  const status=node("div",null,"x-status-strip");
  status.append(node("h2",(account.buffer_language?languageName[account.buffer_language]+" · ":"")+"@"+account.username),
    node("span","下書き "+(remote.draftCount??0)+"件"+
      (remote.adoptionEnabled?" · 採用済み "+(remote.adoptedCount??0)+"件":"")+" · 予約 "+reserved.length+"件","subtle"));
  if(next)status.append(node("span","次回 "+xDate(next.scheduled_at)+" · "+next.title,"x-next-post"));
  if(running)status.append(node("span",xStates[running.state],"x-active"));
  else if(latest?.state==="saved")status.append(node("span","直近の案を保存済み","subtle"));
  else if(latest?.state==="review")status.append(node("span",xStates.review,"x-active"));
  desk.append(status,xReservationDelivery(remote,version));
  if(latest?.state==="failed"&&latest.reason){
    const label=latest.generation?"直近の案を保存できませんでした":"直近の案を生成できませんでした";
    const note=node("p",null,"error x-generation-problem");
    note.append(node("strong",label)," · "+xDate(latest.created*1000)+" · "+latest.reason);
    desk.append(note);
  }

  const buffer=remote.buffer, problem=buffer?.gate?.problem;
  if(problem&&xReasons[problem])desk.append(node("p",xReasons[problem]+(buffer.gate.retry_at&&Date.parse(buffer.gate.retry_at)>Date.now()?
    " · 次回確認 "+xDate(buffer.gate.retry_at):""),"error"));
  if(!account.buffer_ready)desk.append(node("p","履歴表示中。Bufferの投稿先を確認してください。","subtle"));
  if(data.local.problem&&!data.local.runs.some(run=>run.reason===data.local.problem))
    desk.append(node("p",data.local.problem,"error"));
  if(health?.problem)desk.append(node("p","VPSのワーカーとDBの状態を確認してください。","error"));
  const settings=xSettings(remote,version);
  settings.open=opened.has(settings.id);
  setup.append(settings);
  setup.append(node("p","生成側 "+(replenishEnabled?"自動補充":"手動生成")+
    " · 送信ワーカー "+(health?.problem?"要確認":online?"稼働中":"未接続・停止")+" · 最終同期 "+xDate(remote.syncedAt),"subtle"));
  if(buffer?.target)setup.append(node("p","Buffer投稿先 "+buffer.target.organization_name+" · @"+buffer.target.handle,"subtle"));

  const modelOptions=(xModelCatalogue?.items??[]).filter(item=>remote.adoptionEnabled||item.family!=="Claude");
  const savedModel=data.local.modelAccounts?.[account.id]||"";
  const defaultModel=modelOptions.find(item=>item.id===xModelCatalogue?.defaultId);
  const selectedModel=savedModel?modelOptions.find(item=>item.id===savedModel):defaultModel;
  const choices=[["",defaultModel?"既定 · "+defaultModel.label:"既定モデルを取得できません"],
    ...modelOptions.map(item=>[item.id,item.label])];
  if(savedModel&&!selectedModel)choices.push([savedModel,savedModel+"（利用不可）"]);
  const generate=node("details",null,"x-options");
  generate.id="x-post-generation";
  generate.open=opened.has(generate.id);
  generate.append(node("summary","リンク設定"));
  const modelField=node("div",null,"x-model-select");
  const model=publishSelect(modelField,"生成モデル","model",choices,savedModel);
  const form=node("div",null,"x-controls");
  model.disabled=!modelOptions.length;
  const languageChoices=account.settings.languages;
  if(!languageChoices.includes(xDraftLanguage))xDraftLanguage=languageChoices[0];
  if(!account.buffer_language){
    const language=publishSelect(form,"投稿言語","language",languageChoices.map(lang=>[lang,languageName[lang]]),xDraftLanguage);
    language.onchange=()=>{xDraftLanguage=language.value;};
  }
  const target=publishSelect(form,"投稿に載せるリンク","target",[["theme","Plunodeのテーマ固定版"],["video","YouTubeの動画"]],xLinkKind);
  target.onchange=()=>{xLinkKind=target.value;};
  const actions=node("div",null,"x-toolbar x-creation");
  actions.append(modelField);
  const reading=publishSelect(actions,"資料の読み方","materialMode",
    [["standard","資料をまとめて渡す"],["browse","気になる資料を開く（試用）"]],xMaterialMode);
  reading.onchange=()=>{xMaterialMode=reading.value;};
  generate.append(form);

  const canGenerate=account.buffer_ready&&Boolean(selectedModel)&&!running;
  const closedThemes=data.local.completedThemes?(data.local.completedThemes[account.id]??{}):null;
  const completed=xDesk.tab==="draft"?closedThemes:null;
  const posts=[...new Map([...remote.posts,...(data.adopted?.posts??[])].map(post=>[post.id,post])).values()];
  if(xDesk.tab==="draft")posts.sort((a,b)=>(Date.parse(b.created_at)||0)-(Date.parse(a.created_at)||0));
  const rows=xThemeRows(remote,posts);
  for(const row of rows)row.draftDone=Boolean(closedThemes?.[row.id]);
  const theme=rows.find(row=>row.id===xDesk.themeId);
  const excluded=remote.excluded.includes(xDesk.themeId);
  const addProposal=(themeId,label="別案を追加")=>{
    const button=xMutation(label,"generate",()=>({
      themeId,language:account.buffer_language||xDraftLanguage,linkKind:xLinkKind,materialMode:xMaterialMode,
    }),version);
    button.disabled=!canGenerate||remote.excluded.includes(themeId);
    return button;
  };
  const generateButton=addProposal(xDesk.themeId,xDesk.themeId?(theme?.count?"別案を追加":"このテーマの案を作る"):"テーマ自動選択で生成");
  actions.append(generateButton);
  if(xDesk.themeId){
    const exclusions=node("details",null,"x-options");
    exclusions.id="x-theme-options";
    exclusions.open=opened.has(exclusions.id)||excluded;
    exclusions.append(node("summary","テーマ設定"+(excluded?" · 対象外":"")),xMutation(
      excluded?"このテーマの対象除外を解除":"このテーマを対象外にする","exclude",
      ()=>({themeId:xDesk.themeId,excluded:!excluded}),version));
    actions.append(exclusions);
  }
  actions.append(generate,setup);
  model.onchange=async()=>{
    const selection=model.value;
    model.disabled=generateButton.disabled=true;
    try{
      await xPost({action:"configure",environment,accountId:account.id,model:selection});
      if(version!==state.routeVersion||environment!==xDesk.environment||account.id!==xDesk.accountId)return;
      await refreshXDesk(version);
      notify("この投稿先の生成モデルを保存しました。");
    }catch(error){
      model.value=savedModel;
      model.disabled=!modelOptions.length;
      generateButton.disabled=!canGenerate||excluded;
      notify(error.message,true);
    }
  };
  if(!selectedModel)generate.append(node("p","利用可能な生成モデルを確認してください。","error"));
  if(xDesk.themeId){
    const heading=node("div",null,"x-theme-focus");
    const all=node("a","テーマ一覧","text-link"); all.href="#x-posts/themes";
    heading.append(all,node("h3",theme?.title||"選択中のテーマ"));
    if(theme)heading.append(node("span",xThemeStatus(theme),"subtle"));
    desk.append(heading);
  }
  desk.append(actions);
  const toolbar=node("div",null,"x-toolbar x-list-tools");
  const nav=node("nav",null,"x-toolbar");
  nav.setAttribute("aria-label","X投稿の一覧");
  const tabs=xTabs.filter(([id])=>id!=="adopted"||remote.adoptionEnabled);
  const visibleTabs=xDesk.themeId?tabs:[...tabs,["themes","テーマ一覧"]];
  for(const [id,label] of visibleTabs){
    const button=publishingButton(label,async()=>{
      xDesk.tab=id; xDesk.offset=0; await refreshXDesk(version);
    });
    button.setAttribute("aria-pressed",String(xDesk.tab===id));
    nav.append(button);
  }
  toolbar.append(nav);
  desk.append(toolbar);
  if(data.adoptedProblem)desk.append(node("p",data.adoptedProblem,"error"));
  if(xDesk.tab==="themes")desk.append(xThemeList(rows));
  else{
    const list=node("section",null,"x-list");
    if(xDesk.tab==="adopted"&&!xDesk.themeId&&remote.adoptedScheduleEnabled&&remote.adoptedCount){
      const {open,plan}=xAdoptedSchedule(remote.account,version);
      toolbar.append(open);
      list.append(plan);
    }
    toolbar.append(xPreviewThemeControls(list));
    if(completed&&posts.length){
      list.append(node("p","投稿する案は「採用」し、日時は「採用済み」で指定します。確認を終えたテーマは「下書き完了」で閉じられます。","subtle x-draft-guide"));
    }
    if(!posts.length)list.append(node("p",xDesk.tab==="draft"?"下書きはありません。":
      xDesk.tab==="adopted"?"日時未定の採用案はありません。":xDesk.tab==="planned"?"表示する予約はありません。":
      "該当する投稿はありません。","subtle x-empty"));
    if(["draft","adopted","posted"].includes(xDesk.tab)){
      const packing=xDesk.tab!=="posted"&&!xDesk.themeId;
      const finishedPosts=posts.filter(post=>completed?.[post.theme_id]);
      const activePosts=posts.filter(post=>!completed?.[post.theme_id]);
      const activeGroups=xGroupedPosts(activePosts,remote,version,canGenerate,opened,closedDrafts,addProposal,completed);
      if(packing&&activeGroups.length){
        const active=node("div",null,"x-draft-list");
        active.append(...activeGroups);
        list.append(active);
      }else list.append(...activeGroups);
      if(finishedPosts.length){
        if(!activeGroups.length)list.append(node("p","作業中の下書きはありません。","subtle x-empty"));
        const finished=node("div",null,packing?"x-draft-list":null);
        finished.append(...xGroupedPosts(finishedPosts,remote,version,canGenerate,opened,closedDrafts,addProposal,completed,true));
        list.append(xThemeFolder("completed","完了済みの下書き",finished,opened));
      }
    }else for(const post of remote.posts)list.append(xPostRow(post,remote,version,canGenerate,opened));
    if(xDesk.tab==="draft"&&!xDesk.themeId){
      const newThemes=rows.filter(row=>row.video&&!row.excluded&&!row.count&&!row.draft&&!row.adopted&&!row.planned);
      if(newThemes.length){
        const queue=node("ul",null,"x-theme-list");
        for(const theme of newThemes){
          const row=node("li",null,"x-ungenerated-line");
          const start=addProposal(theme.id,"案を作る");
          start.setAttribute("aria-label",theme.title+"の案を作る");
          row.append(xThemeLink(theme.id,theme.title),start);
          queue.append(row);
        }
        list.append(xThemeFolder("ungenerated","未生成",queue,opened));
      }
    }
    if(data.adopted?.more)list.append(publishingButton("採用済みの一覧を開く",async()=>{
      xDesk.tab="adopted"; xDesk.offset=0; await refreshXDesk(version);
    }));
    desk.append(list);
    if(xDesk.offset||remote.more){
      const paging=node("div",null,"x-toolbar");
      if(xDesk.offset)paging.append(publishingButton("前の30件",async()=>{xDesk.offset-=30; await refreshXDesk(version);}));
      if(remote.more)paging.append(publishingButton("次の30件",async()=>{xDesk.offset+=30; await refreshXDesk(version);}));
      desk.append(paging);
    }
  }
  if(data.local.runs.length)desk.append(xGeneration(data.local.runs,version,opened.has("x-generation-history")));
  clearTimeout(state.poll);
  if(running&&running.state!=="delivery_hold"){
    const poll=()=>{
      if(version!==state.routeVersion)return;
      const active=document.activeElement;
      if(desk.querySelector(".x-adopted-plan:not([hidden])")||desk.contains(active)&&active.matches("input,select,textarea")){
        state.poll=setTimeout(poll,4000);
        return;
      }
      refreshXDesk(version).catch(e=>notify(e.message,true));
    };
    state.poll=setTimeout(poll,4000);
  }
}
function xAdoptedSchedule(account,version){
  const plan=node("section",null,"x-adopted-plan");
  plan.hidden=true;
  plan.setAttribute("aria-label","採用済み案の予定案");
  const {environment,accountId}=xDesk;
  const open=publishingButton("空き枠から予定を組む",async()=>{
    const result=await xPost({action:"preview-adopted-schedule",accountId,environment});
    if(!plan.isConnected||version!==state.routeVersion||environment!==xDesk.environment||accountId!==xDesk.accountId)return;
    const actions=node("div",null,"x-controls");
    const close=publishingButton("閉じる",()=>{plan.hidden=true; open.focus();});
    const heading=result.slots.length?
      result.slots.length+"件の予定案"+(result.remaining?" · 日時未定 "+result.remaining+"件":""):
      "設定した期間内に入れられる案がありません。";
    actions.append(node("strong",heading));
    if(result.slots.length){
      const confirm=xMutation(result.slots.length+"件を予約する","schedule-adopted",()=>({confirmation:result.confirmation}),version,"primary");
      confirm.disabled=account.buffer_ready===false;
      actions.append(confirm);
    }
    actions.append(close);
    plan.replaceChildren(actions);
    if(result.slots.length){
      const list=node("ul",null,"x-adopted-slots");
      for(const item of result.slots){
        const row=node("li"),time=node("time",xDate(item.scheduledAt));
        time.dateTime=item.scheduledAt;
        row.append(time,node("span",item.title));
        list.append(row);
      }
      plan.append(list);
    }
    plan.hidden=false;
  });
  return {open,plan};
}
function xDestinationPicker(destinations,remote,selected,version){
  const nav=node("nav",null,"x-destinations");
  nav.setAttribute("aria-label","投稿先と言語");
  for(const item of [...destinations].sort((a,b)=>Number(b.language==="ja")-Number(a.language==="ja"))){
    const account=remote.accounts.find(candidate=>candidate.id===item.accountId);
    const button=publishingButton(languageName[item.language]+" · @"+item.handle,async()=>{
      if(xDesk.accountId===account.id)return;
      xDesk.accountId=account.id;
      xDesk.offset=0;
      await refreshXDesk(version);
    });
    button.disabled=!account;
    button.setAttribute("aria-pressed",String(!!account&&account.id===selected?.id));
    if(!account)button.title="接続待ち";
    nav.append(button);
  }
  return nav;
}
function xReservationDelivery(remote,version){
  const {account,globalPaused}=remote;
  const enabled=account.mode==="auto"&&!account.paused;
  const panel=node("div",null,"x-toolbar x-reservation-delivery");
  panel.setAttribute("role","group");
  panel.setAttribute("aria-label","予約投稿");
  const selected=node("div",null,"x-reservation-switch");
  selected.setAttribute("role","group");
  selected.setAttribute("aria-label","選択中の投稿先");
  const accountState=!account.buffer_ready?"この投稿先は未接続":!enabled?"この投稿先は停止中":
    globalPaused?"この投稿先は有効":"この投稿先は予約時刻に送信";
  selected.append(node("span",accountState,enabled&&account.buffer_ready?"x-active":"x-delivery-stopped"));
  if(enabled)selected.append(xMutation("この投稿先を停止","pause",()=>({paused:true}),version));
  else if(account.buffer_ready)selected.append(xEnableReservationDelivery(account,globalPaused,version));
  const global=node("div",null,"x-reservation-switch");
  global.setAttribute("role","group");
  global.setAttribute("aria-label","全投稿先");
  global.append(node("span",globalPaused?"全体停止中":"全体停止なし",globalPaused?"x-delivery-stopped":"subtle"),
    xMutation(globalPaused?"全体停止を解除":"全体を停止","global-pause",()=>({paused:!globalPaused}),version));
  const active=remote.accounts.filter(item=>item.buffer_ready&&item.mode==="auto"&&!item.paused);
  if(globalPaused)global.append(node("span",active.length?"再開する投稿先 "+active.map(item=>"@"+item.username).join("、"):"有効な投稿先 0件","subtle"));
  panel.append(node("strong","予約投稿"),selected,global);
  if(!enabled||globalPaused)panel.append(node("span","停止中も下書き・採用・日時の予約ができます。","subtle"));
  return panel;
}
function xEnableReservationDelivery(account,globalPaused,version){
  const environment=xDesk.environment,accountId=account.id;
  const settingsId=xOperation(),resumeId=xOperation();
  return publishingButton(globalPaused?"この投稿先を有効にする":"この投稿先の送信を開始",async()=>{
    if(environment!==xDesk.environment||accountId!==xDesk.accountId)
      throw new Error("表示中の環境・アカウントを読み直してください。");
    if(account.mode!=="auto")await xPost({environment,accountId,action:"settings",operationId:settingsId,
      version:account.version,mode:"auto",settings:account.settings});
    if(account.paused)await xPost({environment,accountId,action:"pause",operationId:resumeId,paused:false});
    if(version!==state.routeVersion||environment!==xDesk.environment||accountId!==xDesk.accountId)return;
    await refreshXDesk(version);
    notify(globalPaused?"この投稿先を有効にしました。送信開始には全体停止の解除が必要です。":
      "この投稿先を有効にしました。予約時刻に送信します。");
  },"primary small");
}
function xSettings(remote,version){
  const {account,buffer,legacyUsage}=remote, s=account.settings;
  const panel=node("details",null,"x-options");
  panel.id="x-frequency-settings";
  panel.append(node("summary","投稿時刻・頻度と利用枠"));
  const form=node("div",null,"x-controls");
  const times=xField(form,"投稿時刻（JST、空白区切り）",s.times.join(" "));
  const daily=xField(form,"1日の上限",s.daily,"number"), monthly=xField(form,"月間投稿の上限",s.monthly,"number");
  const horizon=xField(form,"予約枠の日数",s.horizon,"number"), interval=xField(form,"投稿間隔の下限（分）",s.intervalMinutes,"number");
  let languages=()=>[account.buffer_language];
  if(!account.buffer_language){
    const ja=publishCheck(form,"日本語","ja",s.languages.includes("ja")),en=publishCheck(form,"英語","en",s.languages.includes("en"));
    languages=()=>[ja.checked&&"ja",en.checked&&"en"].filter(Boolean);
  }
  form.append(xMutation("VPSへ設定を保存","settings",()=>({version:account.version,mode:account.mode,settings:{
    times:times.value.trim().split(/\s+/),daily:Number(daily.value),monthly:Number(monthly.value),horizon:Number(horizon.value),
    intervalMinutes:Number(interval.value),
    languages:languages()}}),version));
  panel.append(form,node("p",remote.adoptionEnabled?
    "自動補充の予約は設定に合わせて割り当て直します。個別や一括で確定した日時は維持します。":
    "設定を保存すると将来の予約を新しい枠へ割り当て直します。"));
  if(buffer){
    panel.append(node("p","直近約30日のVPS使用量 · Buffer作成・取消 "+buffer.usage.writes+"回、読取 "+buffer.usage.reads+
      "回。VPSの全チャンネル合計の運用上限 "+buffer.requestLimit+"回。"),
      node("p","Buffer Freeは1チャンネル当たり30日 "+buffer.freeRequests+"リクエスト、Bufferの同時予約 "+buffer.freeQueue+
        "件。MCPなどの利用も同じBuffer枠に含まれます。Plunodeの将来予約はVPSで管理します。"),
      externalLink(buffer.url,"Bufferの公式API利用枠"));
    if(Number.isInteger(buffer.gate?.remaining))panel.append(node("p","Bufferが返した最少残枠 "+buffer.gate.remaining+
      " · 確認 "+xDate(buffer.gate.updated_at)));
  }
  if(legacyUsage?.direct_attempts)panel.append(node("p","旧X直接送信の記録 "+legacyUsage.direct_attempts+"試行 · 当時の概算 "+
    xMoney(legacyUsage.direct_estimated_cents)+"。"));
  return panel;
}
const xLinkCards = new Map();
const xLinkObserver = new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries){
    if(!isIntersecting)continue;
    xLinkObserver.unobserve(target);
    void xShowLinkCard(target);
  }
},{rootMargin:"120px"});

async function xShowLinkCard(card){
  const link=card.href;
  if(!xLinkCards.has(link)){
    if(xLinkCards.size>=64)xLinkCards.delete(xLinkCards.keys().next().value);
    xLinkCards.set(link,api("/api/x-link-preview?url="+encodeURIComponent(link)).catch(()=>({status:"unavailable"})));
  }
  const metadata=await xLinkCards.get(link);
  if(!card.isConnected)return;
  const host=new URL(link).hostname;
  if(metadata.status!=="ready"){
    const status={not_found:"リンク先を開けません。公開状態を確認してください。",missing:"カード情報なし"}[metadata.status]
      ||"カード情報を確認できません";
    card.append(node("small",status,"x-link-host"));
    return;
  }
  card.dataset.layout=metadata.layout;
  const caption=node("span",null,"x-link-caption");
  caption.append(node("strong",metadata.title||host),node("small",host,"x-link-host"));
  card.replaceChildren(caption);
  const source=safeUrl(metadata.image);
  if(source){
    const image=node("img"); image.src=source; image.alt=""; image.decoding="async";
    image.addEventListener("error",()=>{
      image.remove();
      caption.append(node("small","カード画像を表示できません","x-link-host"));
    },{once:true});
    card.prepend(image);
  }
}

function xPreviewThemeControls(list){
  const controls=node("div",null,"x-preview-themes");
  controls.setAttribute("role","group");
  controls.setAttribute("aria-label","プレビュー配色");
  controls.append(node("span","プレビュー配色"));
  const buttons=[["dark","ダーク"],["light","ライト"]].map(([theme,label])=>{
    const button=node("button",label);
    button.type="button";
    button.onclick=()=>{
      xPreviewTheme=theme;
      selectTheme();
      try{localStorage.setItem(xPreviewThemeKey,theme);}catch{}
    };
    return [theme,button];
  });
  function selectTheme(){
    list.dataset.previewTheme=xPreviewTheme;
    for(const [theme,button] of buttons)button.setAttribute("aria-pressed",String(theme===xPreviewTheme));
  }
  controls.append(...buttons.map(([,button])=>button));
  selectTheme();
  return controls;
}

function xPostPreview(post,account){
  const preview=node("section",null,"x-preview");
  const heading=node("div",null,"x-preview-bar");
  heading.append(node("strong","投稿プレビュー"));
  const choices=node("div",null,"x-preview-widths");
  choices.setAttribute("role","group");
  choices.setAttribute("aria-label","投稿プレビューの幅");
  const buttons=[["wide","PC幅"],["narrow","スマホ幅"]].map(([width,label])=>{
    const button=node("button",label);
    button.type="button";
    button.onclick=()=>selectWidth(width);
    return [width,button];
  });
  function selectWidth(width){
    preview.dataset.width=width;
    for(const [id,button] of buttons)button.setAttribute("aria-pressed",String(id===width));
  }
  choices.append(...buttons.map(([,button])=>button));
  selectWidth("narrow");
  heading.append(choices);
  if(typeof post.text==="string"&&post.text){
    const copy=node("button","投稿文をコピー","quiet small");
    copy.type="button";
    copy.onclick=async()=>{
      try{
        await navigator.clipboard.writeText(post.text);
        notify("保存済みの投稿文をコピーしました。");
      }catch{notify("投稿文をコピーできませんでした。",true);}
    };
    heading.append(copy);
  }
  const accountLabel=node("p","@"+account.username,"x-preview-account");
  const body=node("p",post.body,"x-preview-body");
  body.lang=post.language;
  if(post.shareCode){
    heading.append(node("span","配布コード "+post.shareCode,"subtle"));
  }
  const surface=node("div",null,"x-preview-surface");
  surface.append(accountLabel,body);
  preview.append(heading,surface);
  const href=safeUrl(post.link);
  if(href){
    const card=externalLink(href,new URL(href).hostname);
    card.className="x-link-card";
    surface.append(card);
    xLinkObserver.observe(card);
  }
  return {preview,body};
}

function xGroupedPosts(candidates,remote,version,canGenerate,opened,closedDrafts,addProposal,completed,done=false){
  const groups=new Map();
  for(const post of candidates){
    if(!groups.has(post.theme_id))groups.set(post.theme_id,[]);
    groups.get(post.theme_id).push(post);
  }
  return [...groups].map(([id,posts])=>{
    const posted=xDesk.tab==="posted";
    const drafts=posts.filter(post=>!post.adopted_at).length;
    const group=node("details",null,posted?"x-completed-group":"x-draft-group");
    group.id="x-group-"+xDesk.tab+"-"+id+(xDesk.themeId?"-focus":"")+(done?"-done":"");
    group.open=posted||done?opened.has(group.id):!closedDrafts.has(group.id);
    const label=node("summary",null,"x-group-heading");
    const counts=xDesk.tab==="draft"?
      [drafts?"下書き "+drafts:"",drafts<posts.length?"採用済み "+(posts.length-drafts):""].filter(Boolean).join(" · "):
      posts.length+"件";
    label.append(node("strong",xDesk.themeId?xTabs.find(([tab])=>tab===xDesk.tab)[1]:posts[0].title),
      node("span",counts,"subtle"));
    group.append(label);
    if(xDesk.tab==="draft"&&!xDesk.themeId){
      const tools=node("div",null,"x-draft-tools");
      tools.append(addProposal(id),xThemeLink(id,"このテーマを開く"));
      group.append(tools);
    }
    const grid=node("div",null,posts.length>1?"x-post-grid x-post-variants":"x-post-grid");
    grid.append(...posts.map(post=>xPostRow(post,remote,version,canGenerate,opened)));
    group.append(grid);
    if(posted||(xDesk.themeId&&!completed))return group;
    const tile=node("div",null,"x-theme-tile");
    tile.dataset.multiple=String(posts.length>1);
    tile.style.setProperty("--x-theme-columns",String(Math.min(posts.length,5)));
    tile.append(group);
    if(completed)tile.append(xThemeCompletion(id,posts[0].title,done,version));
    return tile;
  });
}

function xEnglishDraftButton(post,remote,version){
  const {accountId,environment,tab}=xDesk;
  if(!remote.englishAdaptationEnabled||remote.account.buffer_language!=="ja"||post.language!=="ja"||!post.adopted_at||
     !["adopted","planned","posted"].includes(tab))return null;
  const english=remote.accounts.find(account=>account.buffer_language==="en"&&account.buffer_ready);
  if(!english)return null;
  const operationId=xOperation();
  const button=publishingButton("英語案を作る",async()=>{
    if(version!==state.routeVersion||environment!==xDesk.environment||accountId!==xDesk.accountId)return;
    await xPost({action:"generate",operationId,accountId:english.id,themeId:post.theme_id,language:"en",
      linkKind:post.link.includes("youtube.com/watch")?"video":"theme",
      sourceJapanese:{accountId,postId:post.id,version:post.version,tab}});
    if(version!==state.routeVersion||environment!==xDesk.environment||accountId!==xDesk.accountId)return;
    xDesk.accountId=english.id;
    xDesk.tab="draft";
    xDesk.offset=0;
    notify();
    await refreshXDesk(version);
  });
  button.title="@"+english.username+" の下書きに保存";
  return button;
}

function xPostRow(post,remote,version,canGenerate,opened){
  const row=node("article",null,"x-post-row");
  row.id="x-post-"+post.id;
  const display=post.state==="accepted"?(xBufferStatuses[post.buffer_status]||xStates.accepted):xStates[post.state];
  const line=node("div",null,"x-post-meta");
  if(!xDesk.themeId&&!["draft","adopted","posted"].includes(xDesk.tab))line.append(node("strong",post.title));
  if(post.adopted_at)line.append(node("span","採用済み","x-adopted-badge"));
  if(!post.adopted_at||post.state!=="draft")line.append(node("span",display||post.state,"x-row-state"));
  const date=post.posted_at||post.scheduled_at;
  if(date)line.append(node("span",xDate(date),"x-row-meta subtle"));
  line.append(node("span",post.length+"/280","x-row-meta subtle"));
  const payload={postId:post.id,version:post.version};
  const editable=!post.buffer_id&&post.provider!=="direct"&&["draft","scheduled","checking","blocked"].includes(post.state);
  if(remote.adoptionEnabled&&editable&&post.state==="draft"){
    line.append(xMutation(post.adopted_at?"採用を取り消す":"採用","adopt",
      ()=>({...payload,adopted:!post.adopted_at}),version,post.adopted_at?undefined:"primary small"));
  }
  const englishDraft=xEnglishDraftButton(post,remote,version);
  if(englishDraft)line.append(englishDraft);
  row.append(line);
  if(xDesk.tab!=="draft"&&remote.adoptionEnabled&&editable&&(post.adopted_at||post.scheduled_at)){
    const timing=node("div",null,"x-controls x-schedule-form");
    const date=xField(timing,"投稿日時（JST）",xLocalInput(post.scheduled_at),"datetime-local");
    const confirm=xMutation(post.scheduled_at?"日時を変更":"日時を予約","schedule",
      ()=>({...payload,scheduledAt:new Date(date.value+":00+09:00").toISOString()}),version,"primary small");
    confirm.disabled=!date.value;
    date.oninput=()=>{confirm.disabled=!date.value;};
    timing.append(confirm);
    if(post.scheduled_at)timing.append(xMutation("予約を外す","schedule",()=>({...payload,scheduledAt:null}),version));
    row.append(timing);
  }
  row.append(xCard(post,remote,version,canGenerate,opened));
  return row;
}

function xCard(post,remote,version,canGenerate,opened){
  const layout=node("div",null,"x-inspect");
  const card=node("section",null,"x-card");
  const {preview,body}=xPostPreview(post,remote.account);
  layout.append(preview,card);
  let englishDraft;
  if(post.language==="en"&&post.generation?.output){
    try{ englishDraft=JSON.parse(post.generation.output); }catch{ /* Older records can hold plain text. */ }
  }
  const sourceJapanese=englishDraft?.sourceJapanese;
  if(sourceJapanese){
    const review=node("details",null,"x-options x-translation-review");
    review.id="x-post-translation-"+post.id;
    review.open=opened.has(review.id);
    review.append(node("summary","日本語で確認"));
    if(englishDraft.body?.normalize("NFC")===post.body&&englishDraft.reviewJapanese){
      review.append(node("strong","生成時の英語案の和訳"),node("p",englishDraft.reviewJapanese));
    }else{
      review.append(node("p","英語本文は生成後に編集されています。","subtle"));
    }
    review.append(node("strong","元の日本語案"),node("p",sourceJapanese.body));
    card.append(review);
  }
  if(!xDesk.themeId&&xDesk.tab!=="draft")card.append(xThemeLink(post.theme_id,"このテーマの投稿案"));
  if(post.provider==="direct")card.append(node("p","旧X直接送信"+(post.x_id?" · X投稿ID "+post.x_id:""),"subtle"));
  if(post.buffer_id)card.append(node("p","Buffer投稿ID "+post.buffer_id,"subtle"));
  if(post.buffer_cancel_requested)card.append(node("p","Bufferへ取消を依頼中"));
  if(post.reason&&!(post.provider==="direct"&&post.state==="uncertain"))
    card.append(node("p",xReasons[post.reason]||"状態を更新して履歴を確認してください。"));
  if(post.xUrl)card.append(externalLink(post.xUrl,"Xで投稿を見る"));
  const payload={postId:post.id,version:post.version};
  let loadBody;
  const editables=["draft","scheduled","checking","blocked"];
  if(editables.includes(post.state)&&!post.buffer_id){
    const edit=node("details",null,"x-options"), form=node("div",null,"x-controls");
    edit.id="x-post-edit-"+post.id;
    edit.open=opened.has(edit.id);
    edit.append(node("summary",remote.adoptionEnabled?"本文を変更":"本文・日時を変更"));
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
    text.oninput=()=>{
      body.textContent=text.value.normalize("NFC").trim();
      clearTimeout(timer);
      timer=setTimeout(check,450);
    };
    loadBody=value=>{
      if(text.value!==post.body&&text.value!==value&&!confirm("本文欄の未保存の編集を置き換えますか？"))return;
      text.value=value;
      text.oninput();
      edit.open=true;
      text.focus();
    };
    edit.append(count,externalLink(post.link,"投稿に載るリンクを確認"));
    const scheduled=remote.adoptionEnabled?null:xField(form,"予定日時（JST）",xLocalInput(post.scheduled_at),"datetime-local");
    if(scheduled)scheduled.disabled=remote.account.mode!=="auto";
    form.append(xMutation(remote.adoptionEnabled?"本文を保存":"本文・日時を保存","edit",()=>({...payload,body:text.value,
      ...(scheduled?.value&&!scheduled.disabled?{scheduledAt:new Date(scheduled.value+":00+09:00").toISOString()}:{}),
    }),version));
    edit.append(form);
    const controls=node("div",null,"x-controls");
    controls.append(xMutation("この候補を取消","cancel",()=>payload,version));
    card.append(edit);
    if(post.state==="draft"&&remote.refinementEnabled)
      card.append(xRefinement(post,version,canGenerate&&!remote.excluded.includes(post.theme_id),opened,loadBody));
    card.append(controls);
  }
  if(remote.postVersionsEnabled)card.append(xPostVersions(post,opened,loadBody));
  if(post.state==="uncertain"&&post.provider==="direct")
    card.append(node("p","旧X直接送信の結果をX上で確認してください。"));
  if(post.provider==="buffer"&&["uncertain","accepted"].includes(post.state)&&!post.buffer_cancel_requested){
    const recover=node("div",null,"x-controls");
    if(!post.buffer_id){
      const id=xField(recover,"Buffer投稿ID","");
      recover.append(xMutation("Buffer投稿IDで照合","reconcile",()=>({...payload,bufferId:id.value.trim()}),version));
    }else{
      recover.append(xMutation("Bufferの結果確認を依頼","reconcile",()=>payload,version));
      if(!post.buffer_cancel_started_at&&["scheduled","draft","needs_approval"].includes(post.buffer_status)&&
        post.buffer_actions?.includes("deletePost"))
        recover.append(xMutation("Bufferの公開を取り消す","cancel",()=>payload,version));
    }
    card.append(recover);
  }
  for(const observation of post.observations){
    if(post.provider==="buffer"){
      const values=Array.isArray(observation.metrics)?observation.metrics:[];
      const labels={reactions:"反応",comments:"返信",reposts:"リポスト",impressions:"表示",clicks:"クリック（Buffer集計）"};
      card.append(node("p",(observation.hours===24?"初回":"約7日後")+"のBuffer観測 · "+(xMetricStates[observation.status]||observation.status)+
        (observation.provider_updated_at?" · Buffer更新 "+xDate(observation.provider_updated_at):"")+
        (values.length?" · "+values.map(metric=>(labels[metric.type]||metric.name)+" "+metric.value).join("、"):"")));
      continue;
    }
    const metrics=observation.metrics??{};
    const values=[["表示",metrics.impressions],["いいね",metrics.likes],["リポスト",metrics.reposts],["返信",metrics.replies],["URLクリック",metrics.urlClicks]];
    card.append(node("p","旧X直接取得 · "+(observation.hours===24?"24時間":"7日")+" · "+(xMetricStates[observation.status]||observation.status)+
      " · "+values.map(([label,value])=>label+" "+(value??"未取得")).join("、")));
  }
  const evidence=node("details",null,"x-options");
  evidence.id="x-post-evidence-"+post.id;
  evidence.open=opened.has(evidence.id);
  evidence.append(node("summary","根拠と生成記録"),node("p",post.fact));
  for(const ref of post.evidence){
    const item=node("div");
    item.append(externalLink(ref.url,ref.locator||"出典を開く"),node("blockquote",ref.excerpt),
      node("p",ref.recordId+" 第"+ref.recordRevision+"版 · "+ref.sourceId+" 第"+ref.sourceRevision+"版","subtle"));
    evidence.append(item);
  }
  const gen=post.generation;
  if(gen)evidence.append(node("p",xGenerationDetails(gen)),node("pre",gen.output));
  card.append(evidence);
  return layout;
}

function xRefinement(post,version,canGenerate,opened,loadBody){
  const panel=node("details",null,"x-options");
  panel.id="x-post-refine-"+post.id;
  panel.open=opened.has(panel.id);
  const instructions=node("textarea");
  instructions.rows=2;
  instructions.maxLength=600;
  instructions.placeholder="例　冒頭を短くして、どんな意外な関係なのか先に伝える";
  panel.append(node("summary","この案を推敲"));
  publishField(panel,"修正したい点","refinement",instructions);
  const generate=xMutation("推敲案を生成","generate",()=>{
    if(!instructions.value.trim())throw new Error("修正したい点を入力してください。");
    return {themeId:post.theme_id,language:post.language,refinement:{postId:post.id,version:post.version,
      tab:post.adopted_at?"adopted":"draft",instructions:instructions.value.trim()}};
  },version);
  generate.disabled=!canGenerate;
  const results=node("div");
  panel.append(generate,results);
  const {accountId,environment}=xDesk;
  xLoadOnOpen(panel,async()=>{
    results.replaceChildren(node("p","推敲案を読込中…","subtle"));
    try{
      const {refinements}=await xPost({action:"refinement-history",accountId,environment,postId:post.id});
      results.replaceChildren();
      for(const [index,refinement] of refinements.entries()){
        const entry=node("details",null,"x-options");
        entry.open=index===0;
        entry.append(node("summary",xDate(refinement.created*1000)+" · "+refinement.instructions),
          node("p",xGenerationDetails(refinement.generation),"subtle"),
          node("strong","推敲前"),node("p",refinement.baseBody,"x-version-body"),
          node("strong","推敲案"),node("p",refinement.body,"x-version-body"),
          node("p",refinement.length+"/280"+(refinement.valid?"":" · 保存前に本文を調整してください"),"subtle"));
        if(refinement.reviewJapanese)entry.append(node("strong","確認用の和訳"),node("p",refinement.reviewJapanese,"x-version-body"));
        if(post.version===refinement.baseVersion||post.body===refinement.baseBody)
          entry.append(publishingButton("この推敲案を本文欄に入れる",()=>loadBody(refinement.body)));
        else entry.append(node("p","推敲元から本文が変わっています。現在の本文から推敲し直せます。","subtle"));
        results.append(entry);
      }
      if(!refinements.length)results.append(node("p","推敲案はまだありません。","subtle"));
    }catch(error){results.replaceChildren(node("p",error.message,"error"));}
  });
  return panel;
}

function xLoadOnOpen(panel,load){
  let started=false;
  const once=()=>{
    if(panel.open&&!started){
      started=true;
      void load();
    }
  };
  panel.addEventListener("toggle",once);
  once();
}

function xPostVersions(post,opened,loadBody){
  const panel=node("details",null,"x-options");
  panel.id="x-post-versions-"+post.id;
  panel.open=opened.has(panel.id);
  panel.append(node("summary","本文の版履歴"));
  const entries=node("div"),status=node("p",null,"subtle");
  panel.append(entries,status);
  const {accountId,environment}=xDesk;
  const more=async(beforeVersion)=>{
    status.replaceChildren("本文の版履歴を読込中…");
    try{
      const result=await xPost({action:"post-versions",accountId,environment,postId:post.id,...(beforeVersion?{beforeVersion}:{})});
      for(const [index,revision] of result.versions.entries()){
        const entry=node("details",null,"x-options");
        const current=!beforeVersion&&index===0&&revision.body===post.body;
        entry.append(node("summary",(current?"現在の本文 · ":"")+xDate(revision.saved_at)+" · 版 "+revision.version),
          node("p",revision.body,"x-version-body"));
        if(loadBody&&!current)entry.append(publishingButton("この版を本文欄に戻す",()=>loadBody(revision.body)));
        entries.append(entry);
      }
      status.replaceChildren();
      if(result.beforeVersion)status.append(publishingButton("さらに前の本文を表示",()=>more(result.beforeVersion)));
      else if(!entries.childElementCount)status.append("保存された本文の版はありません。");
    }catch(error){status.replaceChildren(error.message," ",publishingButton("再読込",()=>more(beforeVersion)));}
  };
  xLoadOnOpen(panel,()=>more());
  return panel;
}

const xEffortLabels={low:"低",medium:"中",high:"高",xhigh:"XHigh",max:"Max",ultra:"Ultra"};
function xGenerationDetails(gen){
  const effort=xEffortLabels[gen.effort]||gen.effort||"推論レベル未取得";
  let access;
  try{ access=JSON.parse(gen.output??"null")?.materialAccess; }catch{ /* Older records can hold plain text. */ }
  const reading=access?" · 資料を開く（"+access.calls+"回・"+access.records+"件）":"";
  return gen.model+" ／ "+effort+reading+" · "+(gen.usage?JSON.stringify(gen.usage):"利用量未取得");
}
function xGeneration(runs,version,open){
  const panel=node("details",null,"x-options x-history");
  panel.id="x-generation-history";
  panel.open=open;
  panel.append(node("summary","生成・配送履歴"));
  for(const run of runs){
    const row=node("div",null,"x-log");
    const reading=run.materialMode==="browse"?" · 資料を開く（試用）":"";
    row.append(node("p",xDate(run.created*1000)+" · "+xStates[run.state]+reading+(run.reason?" · "+run.reason:"")));
    if(run.generation)row.append(node("p",xGenerationDetails(run.generation),"subtle"));
    if(run.canRetryDelivery)row.append(publishingButton("生成済みの案を再送",async()=>{
      await xPost({action:"retry-delivery",operationId:run.id});
      await refreshXDesk(version);
    }));
    panel.append(row);
  }
  return panel;
}
