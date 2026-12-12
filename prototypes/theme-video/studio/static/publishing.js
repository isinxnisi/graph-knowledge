"use strict";

let youtubeEditionTarget = null;
let receiptTimer = null;
let placementTarget = null;
let placementVersion = 0;

function publishingButton(label, handler, kind = "secondary small", reportError = (error) => notify(error.message, true)) {
  const button = node("button", label, kind);
  button.type = "button";
  button.onclick = async () => {
    if (button.disabled) return;
    button.disabled = true;
    try { await handler(); }
    catch (error) { reportError(error); }
    finally { button.disabled = false; }
  };
  return button;
}

function publishField(parent, label, name, control) {
  const wrapper = node("label", label);
  control.name = name;
  wrapper.append(control);
  parent.append(wrapper);
  return control;
}
function publishInput(parent, label, name, value = "", type = "text") {
  const input = node("input");
  input.type = type; input.value = value;
  return publishField(parent, label, name, input);
}
function publishSelect(parent, label, name, items, value) {
  const select = node("select");
  select.append(...items.map(([id, title]) => option(id, title)));
  if (value !== undefined) select.value = value;
  return publishField(parent, label, name, select);
}
const privacyChoices = [["unlisted", "限定公開"], ["private", "非公開"], ["public", "公開"]];

function publishCheck(parent, label, name, checked = false) {
  const input = node("input");
  input.type = "checkbox"; input.name = name; input.checked = Boolean(checked);
  const wrap = node("label", null, "publishing-check");
  wrap.append(input, document.createTextNode(label));
  parent.append(wrap);
  return input;
}

async function openYoutubeSettings(version = state.routeVersion) {
  const data = await api("/api/youtube/settings");
  if (version !== state.routeVersion) return;
  const desk = $("youtube-setup");
  desk.replaceChildren();
  const status = new URLSearchParams(location.search).get("youtube");
  if (status) {
    const href = new URL(location.href);
    href.searchParams.delete("youtube");
    history.replaceState(null, "", href);
    notify(status === "connected" ? "接続したチャンネルを確認してください。"
      : status === "cancelled" ? "Googleとの接続を取り消しました。" : "接続できませんでした。Google側で選んだチャンネル、許可した権限、接続URLを確認してください。",
    status === "failed");
  }
  const form = node("form", null, "action-form");
  form.onsubmit = (event) => event.preventDefault();
  form.append(node("h2", "Google Cloudの接続"));
  form.append(node("p", "YouTube Data API v3を有効にして、ウェブ アプリケーションのOAuthクライアントを作成します。承認済みのリダイレクトURIに次のURLを登録してください。External／Testingでは、投稿するGoogleアカウントをテストユーザーに追加します。", "subtle"));
  const redirect = publishInput(form, "リダイレクトURI", "redirectUri", data.redirectUri || "");
  redirect.readOnly = true;
  const credentials = node("div", null, "model-settings");
  form.append(credentials);
  const clientId = publishInput(credentials, "クライアントID", "clientId");
  const secret = publishInput(credentials, "クライアントシークレット", "clientSecret", "", "password");
  clientId.autocomplete = "off"; secret.autocomplete = "new-password";
  const privacy = publishSelect(form, "新しい投稿の公開範囲", "privacy", privacyChoices, data.defaultPrivacy);
  form.append(publishingButton("設定を保存", async () => {
    const update = {defaultPrivacy: privacy.value};
    if (clientId.value || secret.value) Object.assign(update, {clientId: trim(clientId.value), clientSecret: secret.value});
    await api("/api/youtube/settings", update);
    await openYoutubeSettings(version);
    notify("YouTube設定を保存しました。");
  }, "primary small"));
  desk.append(form);
  for (const lang of ["ja", "en"]) {
    const channel = data.channels?.[lang];
    const section = node("section", null, "action-form");
    section.append(node("h2", languageName[lang] + "チャンネル"));
    section.append(node("p", channel ? [channel.title, channel.handle, channel.id].filter(Boolean).join(" ・ ") : "未接続"));
    if (!data.configured) {
      section.append(node("p", "先にGoogle Cloudの接続設定を保存してください。", "subtle"));
    } else if (data.redirectUri && new URL(data.redirectUri).origin !== location.origin) {
      section.append(externalLink(new URL("/#publishing", data.redirectUri).href, "外部用の制作室でGoogleに接続"));
    } else {
      const connect = async (manage) => {
        const result = await api("/api/youtube/channels/" + lang + "/connect", {manage});
        const address = new URL(result.url);
        if (address.origin !== "https://accounts.google.com") throw new Error("Google OAuthの接続先を確認してください。");
        location.assign(address.href);
      };
      section.append(publishingButton(channel ? "Googleに再接続" : "Googleに接続", () => connect(Boolean(channel?.manage))));
      if (channel && !channel.manage) section.append(publishingButton("公開範囲・字幕の管理を許可", () => connect(true)));
      if (channel) section.append(publishingButton("接続を解除", async () => {
        if (!window.confirm(languageName[lang] + "チャンネルの制作室との接続を解除しますか？")) return;
        await api("/api/youtube/channels/" + lang + "/disconnect", {});
        await openYoutubeSettings(version);
      }, "quiet small"));
    }
    const eligibility = publishSelect(section, "YouTube Studioで確認した機能資格", "eligibility",
      [["", "未確認"], ["false", "標準"], ["true", "中級者以上"]], channel?.intermediate == null ? "" : String(channel.intermediate));
    eligibility.disabled = !channel;
    eligibility.options[0].disabled = true;
    eligibility.onchange = async () => {
      try { await api("/api/youtube/settings", {intermediate: {[lang]: eligibility.value === "true"}}); }
      catch (error) { notify(error.message, true); }
    };
    section.append(node("p", "15分超の投稿とカスタムサムネイルには中級者機能が必要です。YouTube Studio → 設定 → チャンネル → 機能の利用資格で確認できます。", "subtle"));
    desk.append(section);
  }
  view("publishing");
  document.title = "YouTube設定 | Plunode 映像制作室";
}

function closeYoutubeEdition() {
  youtubeEditionTarget = null;
  clearTimeout(receiptTimer);
  const panel = $("youtube-edition");
  if (!panel) return;
  const video = panel.querySelector("video");
  if (video) clearPlayer(video);
  panel.hidden = true;
}
function drawPublishingActions(run, lang) {
  const detail = state.detail, target = youtubeEditionTarget;
  const available = detail && !detail.reference && !detail.trashedAt;
  const open = $("upload-open");
  open.hidden = !available || !run?.editions?.[lang]?.video;
  const history = $("youtube-history-open");
  history.hidden = !detail || Boolean(detail.reference || detail.purgeState);
  history.onclick = () => showYoutubeHistory({caseId: detail.id}).catch((error) => notify(error.message, true));
  $("placement-open").hidden = !available || !detail.themeId;
  $("placement-open").onclick = () => {
    placementTarget = {id: detail.themeId, title: detail.themeTitle};
  };
  if (target && (target.caseId !== detail?.id || target.runId && (target.runId !== run?.id || target.lang !== lang))) {
    closeYoutubeEdition();
  }
  if (!open.hidden) open.onclick = () => {
    $("player").pause();
    $("compare-player").pause();
    showYoutubeEdition({caseId: detail.id, runId: run.id, lang}).catch((error) => notify(error.message, true));
  };
}
function editionYoutubePath(target) {
  return "/api/cases/" + target.caseId + "/runs/" + target.runId + "/" + target.lang + "/youtube";
}
function jobYoutubePath(job, action) {
  return "/api/youtube/jobs/" + encodeURIComponent(job.id) + "/" + action;
}

function youtubeSyncButton(job, channel, refresh, label = "YouTubeの状態を照合") {
  const button = publishingButton(job.action === "sync" ? "照合中…" : label, async () => {
    await api(jobYoutubePath(job, "sync"), {});
    await refresh();
  }, "quiet small");
  button.disabled = Boolean(job.action) || !channel || job.channelId !== channel.id;
  return button;
}

function thumbnailUploadAvailable(job, channel) {
  return Boolean(channel && job.videoId && job.status === "ready" && job.channelId === channel.id && channel.intermediate !== false);
}

function youtubeUploadPending(job) {
  return ["queued", "uploading", "processing"].includes(job.status);
}

function addDescriptionLinksButton(parent, description, path, announce = notify, reportError) {
  parent.append(publishingButton("リンクの重複を整理", async () => {
    const before = description.value;
    const cleaned = await api(path + "/description-links", {description: before});
    if (!description.isConnected || description.value !== before) return;
    description.value = cleaned.description;
    announce(cleaned.description === before ? "整理する重複リンクはありません。" : "概要欄のリンクを整理しました。");
  }, "quiet small", reportError));
}

function addShortRelatedVideo(group, job, shortSource, themeId) {
  const details = node("details", null, "panel");
  details.append(node("summary", "ショートの関連動画"));
  details.append(node("p", "YouTube Studioの「関連動画」で対象を選んで保存します。チャンネルの上級者向け機能が必要です。", "subtle"));
  const selected = node("div", null, "placement-video-selected");
  const select = publishingButton("関連動画の候補を選ぶ", async () => {
    const {youtube} = await api("/api/publication/status");
    if (!select.isConnected) return;
    const priority = (entry) => Number(entry.caseId === shortSource.caseId) * 4
      + Number(entry.runId === shortSource.runId) * 2 + Number(entry.themeId === themeId);
    const candidates = youtube.filter((entry) => entry.channelId === job.channelId && entry.lang === job.lang
      && entry.status === "ready" && /^[A-Za-z0-9_-]{11}$/.test(entry.videoId) && entry.videoId !== job.videoId
      && ["public", "unlisted"].includes(entry.privacy))
      .sort((left, right) => priority(right) - priority(left));
    openVideoPicker(select, {
      title: "ショートの関連動画の候補を選ぶ",
      hint: "制作室で投稿・登録済みの、同じチャンネルの公開・限定公開動画です。元の作品を先頭に表示します。",
      candidates, currentVideo: selected.dataset.videoId,
      empty: "制作室に候補はありません。YouTube Studioでチャンネル内の動画を選べます。",
      choose: (item) => {
        selected.dataset.videoId = item.videoId;
        selected.replaceChildren(placementVideoInfo(item));
        const name = placementVideoName(item);
        if (name) selected.append(publishingButton("動画名をコピー", async () => {
          await navigator.clipboard.writeText(name);
          notify("動画名をコピーしました。");
        }, "quiet small"));
      },
    });
  }, "quiet small");
  select.setAttribute("aria-haspopup", "dialog");
  details.append(select, selected, externalLink("https://studio.youtube.com/video/" + job.videoId + "/edit",
    "YouTube Studioでこのショートの詳細を開く ↗"));
  group.append(details);
}

function addYoutubeReceipt(panel, job, target, channel, openDescription, refreshReceipts) {
  const group = node("section", null, "youtube-receipt");
  const label = youtubeLabels[libraryVideoState(job)] || "確認待ち";
  const trial = !target && runNumber(job.runId);
  const heading = [!target && languageName[job.lang], trial && "試行 " + trial, label, job.videoId].filter(Boolean);
  group.append(node("h3", heading.join(" ・ ")));
  if (!target && job.metadata?.title) group.append(node("p", job.metadata.title, "subtle"));
  if (job.videoId && /^[A-Za-z0-9_-]{11}$/.test(job.videoId)) {
    group.append(externalLink("https://www.youtube.com/watch?v=" + job.videoId, "YouTubeで確認 ↗"), document.createTextNode("　"));
    group.append(externalLink("https://studio.youtube.com/video/" + job.videoId + "/edit", "YouTube Studio ↗"));
  }
  if (job.mediaVariant === "captioned") group.append(node("p", "追加字幕を入れた投稿用版", "subtle"));
  if (job.error) group.append(node("p", job.error, "subtle"));
  if (job.action === "description") group.append(node("p", "概要欄の更新を受付済み", "subtle"));
  const thumbnailStatus = job.action === "thumbnail" ? "サムネイル更新を受付済み" : job.thumbnail === "done" ? "サムネイル設定済み" : "";
  if (job.captions || thumbnailStatus) group.append(node("p", [job.captions && "字幕 " + job.captions,
    thumbnailStatus].filter(Boolean).join(" ／ "), "subtle"));
  const action = async (kind, params = {}) => {
    await api(jobYoutubePath(job, kind), params);
    await showYoutubeEdition(target);
  };
  if (job.videoId) group.append(youtubeSyncButton(job, channel, refreshReceipts));
  if (!target) {
    panel.append(group);
    return;
  }
  if (job.canCancel) group.append(publishingButton("送信を取り消す", async () => {
    if (window.confirm("この送信を取り消しますか？")) await action("cancel");
  }));
  if (["failed", "attention"].includes(job.status) && !job.videoId) group.append(publishingButton("送信を再開", () => action("retry")));
  if (["unknown", "uncertain"].includes(job.status)) {
    group.append(node("p", "結果が未確定です。YouTube Studioで投稿済み一覧を確認し、該当動画があればIDを入力してください。", "subtle"));
    const id = publishInput(group, "照合する動画ID", "videoId");
    const confirmed = publishCheck(group, "実際の映像と言語を確認済み", "confirmLanguage");
    group.append(publishingButton("照合", () => action("reconcile", {videoId: trim(id.value), confirmLanguage: confirmed.checked})));
  }
  const canEdit = job.videoId && job.channelId === channel?.id && ["ready", "processing"].includes(job.status);
  if (canEdit) {
    const edit = publishingButton("YouTubeの概要欄を読み込む", () => openDescription(job));
    edit.disabled = Boolean(job.action);
    group.append(edit);
  }
  if (canEdit && channel.manage) {
    const privacy = publishSelect(group, "この動画の公開範囲", "privacy", privacyChoices, job.privacy);
    group.append(publishingButton("公開範囲を変更", async () => {
      if (privacy.value !== job.privacy && window.confirm("この動画を「" + privacy.selectedOptions[0].textContent + "」に変更しますか？")) {
        await action("privacy", {privacy: privacy.value});
      }
    }));
    if (job.status === "ready") group.append(publishingButton("この版のSRTを送る", () => action("captions")));
  } else if (canEdit) {
    group.append(node("p", "制作室から概要欄・公開範囲を更新したり字幕を送るには、YouTube設定で管理を許可してください。YouTube Studioで編集した場合は「YouTubeの状態を照合」で反映できます。", "subtle"));
  }
  if (thumbnailUploadAvailable(job, channel)) mountManualYoutubeThumbnail(group, job, action);
  const {shortSource, themeId} = state.detail;
  if (shortSource && job.status === "ready" && /^[A-Za-z0-9_-]{11}$/.test(job.videoId)) {
    addShortRelatedVideo(group, job, shortSource, themeId);
  }
  panel.append(group);
}

function mountManualYoutubeThumbnail(panel, job, action, reportError) {
  const manual = node("details", null, "youtube-thumbnail-manual");
  manual.append(node("summary", "画像ファイルでサムネイルを更新"));
  const file = publishInput(manual, "PNG / JPEG", "thumbnail", "", "file");
  file.accept = "image/png,image/jpeg";
  const send = publishingButton("この画像をYouTubeに設定", async () => {
    const image = file.files[0];
    if (!image || !["image/png", "image/jpeg"].includes(image.type) || image.size > 50_000_000) {
      throw new Error("制作室から送るサムネイルは50 MB以内のPNGまたはJPEGを選んでください。");
    }
    const encoded = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = reject; reader.readAsDataURL(image);
    });
    await action("thumbnail", {imageBase64: encoded, contentType: image.type});
  }, "secondary small", reportError);
  send.disabled = Boolean(job.action);
  manual.append(send);
  panel.append(manual);
}

function mountUploadPreview(panel, target, edition, {
  active = () => youtubeEditionTarget === target, thumbnailOnly = false, initialVariant = "original",
} = {}) {
  const url = editionYoutubePath(target).replace(/youtube$/, "upload-captions");
  const preview = node("section", null, "panel youtube-upload-preview");
  preview.append(node("h3", thumbnailOnly ? "サムネイルに使う映像" : "投稿する映像の試写"),
    node("p", thumbnailOnly ? "再生位置から候補を追加できます。" :
      "消音で始まります。投稿するMP4に入っている文字を確認できます。", "subtle"));
  const selected = publishSelect(preview, "投稿する映像", "mediaVariant",
    [["original", "元のMP4"]], "original");
  selected.parentElement.hidden = thumbnailOnly;
  const screen = node("video");
  screen.controls = true; screen.muted = true; screen.playsInline = true; screen.preload = "metadata";
  screen.setAttribute("aria-label", "投稿する映像");
  const disableTextTracks = () => {
    for (const track of screen.textTracks) track.mode = "disabled";
  };
  screen.addEventListener("loadedmetadata", disableTextTracks);
  screen.textTracks.addEventListener("addtrack", disableTextTracks);
  const status = node("p", null, "subtle");
  status.setAttribute("role", "status");
  let captionedVideo;
  const updatePlayer = () => setPlayer(screen, selected.value === "captioned" ? captionedVideo : edition.video);
  selected.addEventListener("change", updatePlayer);
  updatePlayer();

  const run = publishingButton("SRTから字幕を入れたMP4を書き出す", async () => {
    await api(url, {});
    await poll(true);
  }, "secondary small");
  run.hidden = true;
  preview.append(screen, run, status);
  panel.append(preview);

  let timer;
  const isActive = () => active() && preview.isConnected;
  async function poll(selectCaptioned = false) {
    if (!isActive()) return;
    const result = await api(url);
    if (!isActive()) return;
    captionedVideo = result.status === "ready" ? result.video : null;
    if (captionedVideo && !selected.options[1]) selected.add(option("captioned", "字幕を追加したMP4"));
    if (!captionedVideo) selected.options[1]?.remove();
    if (captionedVideo && selectCaptioned) selected.value = "captioned";
    updatePlayer();
    const inProgress = ["queued", "running"].includes(result.status);
    run.hidden = !result.hasSubtitles || inProgress || Boolean(captionedVideo);
    status.textContent = {
      queued: "字幕入りMP4の書き出し待ち",
      running: "字幕入りMP4を書き出し中",
      ready: "字幕を追加したMP4を選んで試写できます。元のMP4と切り替えて確認できます。",
    }[result.status] || result.error || (result.hasSubtitles
      ? "元の映像の字幕が足りない場合は、SRTから字幕を入れたMP4を作れます。"
      : "この版に字幕を書き出すためのSRTはありません。");
    clearTimeout(timer);
    if (inProgress) timer = setTimeout(() => {
      poll(selectCaptioned).catch(showPreviewError);
    }, 3000);
  }
  function showPreviewError(error) {
    status.textContent = error.message;
  }
  if (!thumbnailOnly) poll(initialVariant === "captioned").catch(showPreviewError);
  return {mediaVariant: selected, screen};
}

function mountYoutubeThumbnails(panel, target, preview, channel, refreshReceipts, {
  isCurrent = () => youtubeEditionTarget === target,
} = {}) {
  const path = editionYoutubePath(target) + "/thumbnail-candidates";
  const section = node("section", null, "youtube-thumbnails");
  section.hidden = true;
  const controls = node("fieldset", null, "youtube-thumbnail-controls");
  const toolbox = node("div", null, "youtube-thumbnail-toolbox");
  const designTools = node("fieldset", null, "youtube-thumbnail-toolbox thumbnail-design");
  designTools.hidden = true;
  const note = publishInput(designTools, "生成への要望（任意）", "thumbnailDesignNote");
  note.placeholder = "生かしたい固有名詞や絵の手がかり";
  note.maxLength = 500;
  const designStatus = node("span", null, "subtle");
  designStatus.setAttribute("role", "status");
  const title = publishInput(toolbox, "画像に入れる短い言葉（任意）", "thumbnailTitle");
  title.maxLength = 40;
  const status = node("p", null, "subtle");
  status.setAttribute("role", "status");
  const candidates = node("div", null, "youtube-thumbnail-grid");
  candidates.setAttribute("role", "group");
  candidates.setAttribute("aria-label", "サムネイル候補");
  const actions = node("div", null, "youtube-thumbnail-actions");
  const active = () => isCurrent() && section.isConnected;
  let result = {candidates: [], selectedId: null};
  let pollTimer;
  let revision = 0;
  let jobs = [];
  const sending = new Set();

  function showActions() {
    actions.replaceChildren();
    const selected = result.candidates.find((item) => item.id === result.selectedId);
    const address = safeUrl(selected?.url, true);
    if (!address) return;
    const download = node("a", "選んだ画像を保存", "text-link");
    download.href = address;
    download.download = "plunode-thumbnail-" + target.lang + ".jpg";
    actions.append(download);
    const ready = jobs.filter((job) => thumbnailUploadAvailable(job, channel));
    if (ready.length) {
      for (const job of ready) {
        const label = ready.length > 1 ? "YouTubeを更新（" + job.videoId + "）" : "YouTubeのサムネイルを更新";
        const button = publishingButton(label, async () => {
          if (sending.has(job.id)) return;
          if (!window.confirm("YouTube動画（" + job.videoId + "）のサムネイルを、この画像に更新しますか？")) return;
          sending.add(job.id);
          try {
            await api(jobYoutubePath(job, "thumbnail"), {candidateId: selected.id});
            if (!active()) return;
            status.textContent = "YouTubeへの更新を受け付けました。";
            await refreshReceipts();
          } finally {
            sending.delete(job.id);
            if (active()) showActions();
          }
        }, "secondary small", (error) => { if (active()) status.textContent = error.message; });
        button.disabled = Boolean(job.action) || sending.has(job.id);
        actions.append(button);
      }
    } else {
      actions.append(node("span", channel?.intermediate === false
        ? "YouTubeへの設定は、このチャンネルの電話認証後に使えます。"
        : channel ? "このチャンネルで動画の処理が完了すると設定できます。"
          : "YouTubeチャンネル接続後に投稿先へ設定できます。", "subtle"));
    }
  }

  function showCandidates(focusId) {
    candidates.replaceChildren();
    const first = result.candidates[0];
    candidates.classList.toggle("portrait", Boolean(first && first.height > first.width));
    for (const item of result.candidates) {
      const address = safeUrl(item.url, true);
      if (!address) continue;
      const seconds = Math.floor(item.time);
      const stamp = item.layout === "design" ? "本編からデザイン" :
        Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
      const selected = item.id === result.selectedId;
      const card = publishingButton(null, () => {
        if (!selected) return change({action: "select", candidateId: item.id}, "候補を保存中…");
      }, "youtube-thumbnail-candidate");
      card.dataset.candidateId = item.id;
      card.setAttribute("aria-pressed", String(selected));
      const style = {headline: "見出し付き", frame: "映像の場面", design: "生成画像"}[item.layout] || "";
      card.setAttribute("aria-label", stamp + " " + style + "の候補を採用");
      const image = node("img");
      image.src = address;
      image.alt = "";
      image.width = item.width;
      image.height = item.height;
      image.loading = "lazy";
      image.decoding = "async";
      card.append(image, node("span", stamp + (item.layout === "headline" ? " ・ 見出し" : "") + (selected ? " ・ 採用" : "")));
      candidates.append(card);
    }
    showActions();
    if (focusId) Array.from(candidates.children).find((card) => card.dataset.candidateId === focusId)?.focus();
  }

  function updateDesign() {
    clearTimeout(pollTimer);
    const job = result.design;
    designTools.hidden = !job;
    const busy = job?.status === "queued" || job?.status === "running";
    designTools.disabled = busy;
    designStatus.textContent = {queued: "生成待ち", running: "本編からサムネイルを生成中…",
      ready: "生成した画像を候補に追加しました。", failed: job?.error}[job?.status] || "";
    if (busy) pollTimer = setTimeout(refreshDesign, 3000);
  }

  async function refreshDesign() {
    if (!active()) return;
    const version = revision;
    try {
      const next = await api(path);
      if (!active() || version !== revision) return;
      const finished = result.design?.status !== next.design?.status && next.design?.status === "ready";
      result = next;
      if (finished) showCandidates();
      updateDesign();
    } catch (error) {
      if (!active() || version !== revision) return;
      designStatus.textContent = error.message;
      pollTimer = setTimeout(refreshDesign, 5000);
    }
  }

  async function change(command, waiting) {
    if (controls.disabled) return;
    revision++;
    clearTimeout(pollTimer);
    controls.disabled = true;
    status.textContent = waiting;
    try {
      const next = await api(path, command);
      if (!active()) return;
      result = next;
      controls.disabled = false;
      showCandidates(command.candidateId);
      status.textContent = command.action === "select" ? "投稿用の画像として保存しました。" : "";
    } catch (error) {
      if (active()) status.textContent = error.message;
    } finally {
      controls.disabled = false;
      if (active()) updateDesign();
    }
  }

  if (preview) {
    const design = publishingButton("本編からサムネイルを生成", () =>
      change({action: "design", note: trim(note.value)}, "生成を依頼中…"), "primary small");
    designTools.append(design, designStatus);
    const generate = publishingButton("場面を切り出す", () => change({action: "generate", title: trim(title.value)}, "完成動画から候補を作成中…"));
    const capture = publishingButton("試写中の場面を追加", () => {
      const time = Math.round(preview.screen.currentTime * 1000) / 1000;
      return change({action: "capture", title: trim(title.value), time}, "試写中の場面から候補を作成中…");
    });
    const setCapture = () => {
      const original = preview.mediaVariant.value === "original";
      capture.disabled = !original || !Number.isFinite(preview.screen.duration) || preview.screen.readyState < 1;
      capture.title = original ? "試写の再生位置を使います。" : "元のMP4に切り替えると場面を追加できます。";
    };
    for (const event of ["loadedmetadata", "emptied", "durationchange"]) preview.screen.addEventListener(event, setCapture);
    preview.mediaVariant.addEventListener("change", setCapture);
    setCapture();
    toolbox.append(generate, capture);
    controls.append(designTools, toolbox);
  }
  controls.append(candidates, actions);
  section.append(node("h3", "YouTubeサムネイル"), controls, status);
  panel.append(section);
  controls.disabled = true;
  api(path).then((value) => {
    if (!active()) return;
    result = value;
    showCandidates();
    updateDesign();
    section.hidden = false;
  }).catch((error) => {
    if (!active() || (error.status === 404 && error.message === "見つかりません。")) return;
    section.hidden = false;
    status.textContent = error.message;
  }).finally(() => { controls.disabled = false; });
  return (editionJobs) => {
    jobs = editionJobs;
    showActions();
  };
}

async function showYoutubeHistory(target) {
  youtubeEditionTarget = target;
  clearTimeout(receiptTimer);
  const panel = $("youtube-edition");
  const path = "/api/cases/" + target.caseId + "/youtube";
  const [settings, history] = await Promise.all([api("/api/youtube/settings"), api(path)]);
  if (youtubeEditionTarget !== target) return;
  const receipts = node("div");
  const draw = ({items}) => {
    const linked = items.filter((job) => job.videoId);
    receipts.replaceChildren();
    if (!linked.length) receipts.append(node("p", "YouTubeに投稿・登録済みの動画はありません。", "subtle"));
    if (linked.some((job) => settings.channels?.[job.lang]?.id !== job.channelId)) {
      const link = node("a", "YouTube設定", "text-link");
      link.href = "#publishing";
      receipts.append(node("p", "照合には、投稿先と同じチャンネルを接続してください。", "subtle"), link);
    }
    for (const job of linked) addYoutubeReceipt(receipts, job, null, settings.channels?.[job.lang], null, refresh);
    clearTimeout(receiptTimer);
    if (linked.some((job) => job.action === "sync" && job.channelId === settings.channels?.[job.lang]?.id)) {
      receiptTimer = setTimeout(() => refresh().catch((error) => notify(error.message, true)), 3000);
    }
  };
  const refresh = async () => {
    const current = await api(path);
    if (youtubeEditionTarget === target) draw(current);
  };
  const previousPlayer = panel.querySelector("video");
  if (previousPlayer) clearPlayer(previousPlayer);
  panel.replaceChildren(node("h2", "YouTube送信履歴"), publishingButton("閉じる", closeYoutubeEdition, "quiet small"), receipts);
  draw(history);
  panel.hidden = false;
}

async function showYoutubeEdition(target) {
  youtubeEditionTarget = target;
  clearTimeout(receiptTimer);
  const panel = $("youtube-edition");
  const path = editionYoutubePath(target);
  const [settings, draft, history] = await Promise.all([
    api("/api/youtube/settings"), api(path), api("/api/cases/" + target.caseId + "/youtube"),
  ]);
  if (youtubeEditionTarget !== target) return;
  const run = currentRuns().find((item) => item.id === target.runId);
  const edition = run?.editions?.[target.lang];
  if (!edition?.video) { closeYoutubeEdition(); return; }
  const channel = settings.channels?.[target.lang];
  const items = history.items.filter((item) => item.runId === target.runId && item.lang === target.lang);
  const receipts = node("section");
  const editor = node("section", null, "panel youtube-draft");
  editor.hidden = true;
  const submittedDescriptions = new Set();
  let openedJob;
  const openDescription = async (job) => {
    openedJob = job;
    const current = await api(jobYoutubePath(job, "description"));
    if (youtubeEditionTarget !== target || openedJob !== job) return;
    editor.replaceChildren(node("h3", "YouTubeの概要欄"), node("p", (current.title || current.videoId) + " ・ " + current.videoId));
    const field = publishField(editor, "既存動画の概要欄", "existingDescription", node("textarea"));
    field.value = current.description;
    field.rows = 8;
    addDescriptionLinksButton(editor, field, path);
    if (channel?.manage) editor.append(publishingButton("この動画の概要欄を更新", async () => {
      if (submittedDescriptions.has(job.id)) return;
      const description = field.value;
      if (description === current.description) { notify("YouTubeの概要欄と同じ内容です。"); return; }
      if (!window.confirm("動画「" + (current.title || current.videoId) + "」（" + current.videoId + "）の概要欄を更新しますか？")) return;
      await api(jobYoutubePath(job, "description"), {
        videoId: current.videoId, expectedVersion: current.version, description,
      });
      submittedDescriptions.add(job.id);
      notify("概要欄の更新を受け付けました。");
      await refreshReceipts();
    }));
    editor.append(publishingButton("閉じる", () => {
      editor.hidden = true;
      openedJob = null;
    }, "quiet small"));
    editor.hidden = false;
    field.focus();
  };
  const drawReceipts = (jobs) => {
    receipts.replaceChildren();
    for (const job of jobs) {
      addYoutubeReceipt(receipts, job, target, channel, openDescription, refreshReceipts);
      if (job.action !== "description" && submittedDescriptions.delete(job.id)) {
        notify(job.error || "YouTubeの概要欄を更新しました。", Boolean(job.error));
      }
    }
    updateThumbnailJobs(jobs);
    clearTimeout(receiptTimer);
    if (jobs.some((job) => ["thumbnail", "description", "sync"].includes(job.action) && job.channelId === channel?.id)) {
      receiptTimer = setTimeout(() => {
        if (receipts.isConnected && youtubeEditionTarget === target) refreshReceipts().catch((error) => notify(error.message, true));
      }, 3000);
    }
  };
  const refreshReceipts = async () => {
    const current = await api("/api/cases/" + target.caseId + "/youtube");
    if (receipts.isConnected && youtubeEditionTarget === target) {
      drawReceipts(current.items.filter((job) => job.runId === target.runId && job.lang === target.lang));
    }
  };
  const previousPlayer = panel.querySelector("video");
  if (previousPlayer) clearPlayer(previousPlayer);
  panel.replaceChildren(node("h2", languageName[target.lang] + "版のYouTube投稿（試行 " + runNumber(target.runId) + "）"),
    node("p", "試行 " + runNumber(target.runId) + " ・ " + run?.plan?.titles?.[target.lang], "form-target"),
    publishingButton("閉じる", closeYoutubeEdition, "quiet small"), publishingButton("送信履歴を更新", refreshReceipts, "quiet small"), receipts, editor);
  if (!channel) {
    const link = node("a", languageName[target.lang] + "チャンネルを接続する", "text-link");
    link.href = "#publishing";
    panel.append(node("p", "投稿先のYouTubeチャンネルが未接続です。"), link);
  }
  const preview = mountUploadPreview(panel, target, edition);
  const {mediaVariant} = preview;
  const updateThumbnailJobs = mountYoutubeThumbnails(panel, target, preview, channel, refreshReceipts);
  drawReceipts(items);
  mountYoutubeDraft(panel, target, {settings, draft, mediaVariant, onSubmitted: async (result) => {
    if (youtubeEditionTarget !== target) return;
    if (result.caseId !== target.caseId || result.runId !== target.runId) {
      const link = node("a", "同じ映像の送信記録を開く", "text-link");
      link.href = caseHash(result.caseId) + "/" + result.runId + "/" + result.lang;
      notify("このチャンネルには同じ映像の送信記録があります。");
      $("notice").append(link);
      return;
    }
    await showYoutubeEdition(target);
    notify("YouTubeへの送信を受け付けました。");
  }});
  if (channel) {
    const existing = node("details", null, "panel");
    existing.append(node("summary", "YouTube Studioで投稿したこの作品を登録"));
    const input = publishInput(existing, "YouTube動画ID", "videoId");
    const confirmed = publishCheck(existing, "実際の映像と言語を確認済み", "confirmLanguage");
    existing.append(publishingButton("この版と紐づける", async () => {
      await api(path + "/register", {videoId: trim(input.value), channelId: channel.id, confirmLanguage: confirmed.checked});
      await showYoutubeEdition(target);
    }));
    panel.append(existing);
  }
  panel.hidden = false;
}


function mountYoutubeDraft(panel, target, {
  settings, draft, mediaVariant, onSubmitted, compact = false, canSubmit = () => true,
  announce = notify, reportError = (error) => notify(error.message, true),
}) {
  const path = editionYoutubePath(target);
  const channel = settings.channels?.[target.lang];
  const form = node("form", null, "youtube-draft");
  panel.append(form);
  form.onsubmit = (event) => event.preventDefault();
  if (!compact) form.append(node("p", channel ? "投稿先　" + channel.title + " " + (channel.handle || channel.id) : "投稿先　未接続"));
  const title = publishInput(form, "タイトル", "title", draft.title || "");
  title.maxLength = 100; title.required = true;
  const description = publishField(form, "概要欄", "description", node("textarea"));
  description.value = draft.description || ""; description.rows = 8;
  addDescriptionLinksButton(form, description, path, announce, reportError);
  const privacy = publishSelect(form, "公開範囲", "privacy", privacyChoices, draft.privacy || settings.defaultPrivacy);
  const extra = node("details", null, "panel");
  extra.append(node("summary", "投稿の詳細設定（タグ・カテゴリ・視聴者）"));
  form.append(extra);
  const tags = publishInput(extra, "タグ（カンマ区切り）", "tags", (draft.tags || []).join(", "));
  extra.append(publishingButton("作品情報からタグを入力", () => {
    tags.value = (draft.suggestedTags || []).join(", ");
    tags.focus();
  }, "quiet small"));
  const categories = [["27", "教育"], ["28", "科学と技術"], ["24", "エンターテインメント"], ["22", "ブログ"], ["1", "映画とアニメ"]];
  const savedCategory = String(draft.categoryId || "27");
  if (!categories.some(([id]) => id === savedCategory)) categories.push([savedCategory, "カテゴリ " + savedCategory]);
  const category = publishSelect(extra, "カテゴリ", "categoryId", categories, savedCategory);
  const audience = publishSelect(extra, "子ども向けの指定", "madeForKids",
    [["false", "子ども向けではない"], ["true", "子ども向け"]], draft.madeForKids === true ? "true" : "false");
  const checks = node("div", null, "publishing-checks");
  (compact ? extra : form).append(checks);
  const synthetic = publishCheck(checks, "申告が必要な合成・改変コンテンツを含む", "containsSyntheticMedia", draft.containsSyntheticMedia);
  const promotion = publishCheck(checks, "有料プロモーションを含む", "paidPromotion", draft.paidPromotion);
  const embed = publishCheck(checks, "外部サイトでの埋め込みを許可する", "embeddable", draft.embeddable !== false);
  const notifySubscribers = publishCheck(checks, "登録者に通知する", "notifySubscribers", draft.notifySubscribers);
  const language = target.lang;
  const formValue = () => ({
    title: trim(title.value), description: description.value,
    tags: tags.value.split(",").map(trim).filter(Boolean), categoryId: category.value,
    defaultLanguage: language, audioLanguage: language, privacy: privacy.value,
    madeForKids: audience.value === "true",
    containsSyntheticMedia: synthetic.checked, paidPromotion: promotion.checked,
    embeddable: embed.checked, notifySubscribers: notifySubscribers.checked,
  });
  const notices = node("p", null, "subtle");
  notices.append(document.createTextNode("YouTubeへの投稿には、"), externalLink("https://www.youtube.com/t/terms", "YouTubeの利用規約"),
    document.createTextNode("と"), externalLink("https://policies.google.com/privacy", "Googleのプライバシーポリシー"),
    document.createTextNode("が適用されます。投稿は他者の著作権やプライバシーを尊重してください。"));
  form.append(notices);
  const actions = node("div", null, "actions");
  actions.append(publishingButton("投稿の下書きを保存", async () => {
    await api(path + "/draft", formValue());
    announce("投稿の下書きを保存しました。");
  }, "secondary small", reportError));

  const submit = node("button", "選んだ公開範囲で投稿", "primary small");
  submit.type = "button";
  let sending = false;
  const updateAvailability = () => { submit.disabled = sending || !canSubmit(); };
  if (channel) {
    actions.append(submit);
    updateAvailability();
    submit.onclick = async () => {
      if (sending || !canSubmit() || !form.reportValidity()) return;
      const metadata = formValue();
      const variant = mediaVariant.value;
      if (!window.confirm("「" + metadata.title + "」の" + languageName[target.lang] + "版（" +
          mediaVariant.selectedOptions[0].textContent + "）を " + channel.title +
          " に「" + privacy.selectedOptions[0].textContent + "」で投稿しますか？")) return;
      sending = true;
      updateAvailability();
      try {
        const result = await api(path + "/submit", {metadata, channelId: channel.id, mediaVariant: variant});
        await onSubmitted(result);
      } catch (error) {
        reportError(error);
      } finally {
        sending = false;
        updateAvailability();
      }
    };
  }
  form.append(actions);
  return {readDraft: formValue, updateAvailability, isSending: () => sending};
}

let themeVideoBatchDialog = null;

function closeThemeVideoBatch() {
  themeVideoBatchDialog?.close();
}

function showThemeVideoBatch(dialog, trigger, cleanup) {
  themeVideoBatchDialog = dialog;
  document.body.append(dialog);
  dialog.addEventListener("close", () => {
    cleanup?.();
    dialog.remove();
    if (themeVideoBatchDialog === dialog) themeVideoBatchDialog = null;
    if (!$("themes-view").hidden) {
      drawThemeVideoList();
      trigger.focus({preventScroll:true});
    }
  }, {once:true});
  dialog.showModal();
}

function openYoutubeBatch(trigger, works, thumbnailsOnly) {
  const mode = thumbnailsOnly ? "サムネイル設定" : "YouTube投稿";
  const history = new Map(works.map((work) => [work.id, themeVideoList.youtube.filter((job) => job.caseId === work.id)]));
  const entries = works.flatMap((work) => ["ja", "en"].filter((lang) => work.completedLangs?.includes(lang) ||
    thumbnailsOnly && history.get(work.id).some((job) => job.lang === lang && (job.videoId || youtubeUploadPending(job))))
    .map((lang) => ({work, lang, drafts:new Map(), duplicates:new Map()})));
  if (!entries.length) return;

  const dialog = node("dialog", null, "youtube-batch");
  const heading = node("h2", mode);
  heading.id = "youtube-batch-heading";
  dialog.setAttribute("aria-labelledby", heading.id);
  const messages = node("p", null, "youtube-batch-notice subtle");
  messages.setAttribute("role", "status");
  const announce = (message) => { if (dialog.open) messages.textContent = message; };
  const reportError = (error) => announce(error.message);
  const header = node("header", null, "youtube-batch-header");
  const close = publishingButton("閉じる", () => {
    if (!blockSwitch()) dialog.close();
  }, "quiet small", reportError);
  close.autofocus = true;
  const reload = publishingButton("状況を更新", async () => {
    if (blockSwitch()) return;
    const connection = await api("/api/youtube/settings");
    if (!dialog.open || blockSwitch()) return;
    const connectionChanged = JSON.stringify(settings) !== JSON.stringify(connection);
    settings = connection;
    await refresh(works.map((work) => work.id));
    if (connectionChanged || !updatePane) await openEntry(index);
  }, "quiet small", reportError);
  header.append(heading, node("span", entries.length + "版", "subtle"), reload, close);
  const content = node("div", null, "youtube-batch-content");
  const queue = node("ol", null, "youtube-batch-queue");
  queue.setAttribute("aria-label", "選んだ作品の言語版");
  const reader = node("section", null, "youtube-batch-reader");
  const navigation = node("div", null, "youtube-batch-navigation");
  const previous = node("button", "前の版", "quiet small");
  const next = node("button", "次の版", "quiet small");
  previous.type = next.type = "button";
  previous.onclick = () => openEntry(index - 1);
  next.onclick = () => openEntry(index + 1);
  const position = node("span", null, "subtle");
  navigation.append(previous, position, next);
  const editor = node("div", null, "youtube-batch-editor");
  reader.append(navigation, editor);
  content.append(queue, reader);
  dialog.append(header, messages, content);

  let index = 0;
  let generation = 0;
  let updatePane = null;
  let stashDraft = null;
  let isSending = null;
  let settings;
  let poll;
  const details = new Map();
  const reads = new Map();
  const jobsFor = (entry) => (history.get(entry.work.id) || []).filter((job) => job.lang === entry.lang);
  const jobsForRun = (entry, runId) => jobsFor(entry).filter((job) =>
    job.runId === runId && job.channelId === settings?.channels?.[entry.lang]?.id);
  const awaiting = (job) => Boolean(job.action) || youtubeUploadPending(job);
  const thumbnailLabel = (job) => {
    if (job.action === "thumbnail") return "設定を受付済み";
    if (job.thumbnail === "done") return "設定済み";
    if (job.status === "ready") {
      if (!settings) return "処理完了";
      const channel = settings.channels?.[job.lang];
      if (channel?.id !== job.channelId) return "接続を確認";
      return channel.intermediate === false ? "電話認証待ち" : "設定可";
    }
    return youtubeLabels[libraryVideoState(job)] || "確認待ち";
  };
  const jobLabel = (job) => youtubeLabels[libraryVideoState(job)] || "受付済み";
  function entryLabel(entry) {
    const jobs = jobsFor(entry);
    if (thumbnailsOnly) {
      const job = jobs.find((item) => item.id === entry.jobId) || jobs.find((item) => item.status === "ready") || jobs[0];
      return job ? thumbnailLabel(job) : "投稿待ち";
    }
    const runId = entry.runId || entry.work.accepted?.[entry.lang] || entry.work.models?.[entry.lang]?.runId;
    const duplicate = entry.duplicates.get(runId);
    if (duplicate) return "送信記録あり";
    const job = settings ? jobsForRun(entry, runId)[0] : jobs.find((item) => item.runId === runId);
    return job ? jobLabel(job) : !runId && jobs.length ? "試行を確認" : "未投稿";
  }
  function blockSwitch() {
    if (!isSending?.()) return false;
    announce("この動画の投稿受付を確認中です。");
    return true;
  }
  const queueButtons = entries.map((entry, offset) => {
    const item = node("li");
    const button = publishingButton(null, () => openEntry(offset), "youtube-batch-row", reportError);
    const result = node("span", null, "youtube-batch-row-status");
    const language = node("span", entry.lang === "ja" ? "日" : "英", "youtube-batch-language");
    const title = node("span", entry.work.title, "youtube-batch-row-title");
    title.title = entry.work.title;
    button.append(language, title, result);
    item.append(button);
    queue.append(item);
    return {button, result};
  });
  function updateQueue() {
    const step = index + 1;
    position.textContent = step + " / " + entries.length;
    previous.disabled = step === 1;
    next.disabled = step === entries.length;
    queueButtons.forEach(({button, result}, i) => {
      button.setAttribute("aria-current", i === index ? "true" : "false");
      result.textContent = entryLabel(entries[i]);
    });
  }

  async function readHistory(id) {
    const request = (reads.get(id) || 0) + 1;
    reads.set(id, request);
    const result = await api("/api/cases/" + encodeURIComponent(id) + "/youtube");
    if (!dialog.open || reads.get(id) !== request) return;
    history.set(id, result.items);
    themeVideoList.youtube = themeVideoList.youtube.filter((job) => job.caseId !== id).concat(result.items);
    updateQueue();
    if (entries[index].work.id === id) updatePane?.();
    schedulePoll();
  }

  async function refresh(ids) {
    for (let offset = 0; dialog.open && offset < ids.length; offset += 6) {
      const results = await Promise.allSettled(ids.slice(offset, offset + 6).map(readHistory));
      const failure = results.find((result) => result.status === "rejected");
      if (failure) reportError(failure.reason);
    }
    schedulePoll();
  }

  function schedulePoll() {
    clearTimeout(poll);
    if (!dialog.open) return;
    const ids = [...history].filter(([, jobs]) => jobs.some(awaiting)).map(([id]) => id);
    if (ids.length) poll = setTimeout(() => refresh(ids), 3500);
  }

  function registerSubmitted(result, entry, runId) {
    const sameEdition = result.caseId === entry.work.id && result.runId === runId && result.lang === entry.lang;
    if (!sameEdition) {
      entry.duplicates.set(runId, result);
      return false;
    }
    const jobs = history.get(entry.work.id) || [];
    history.set(entry.work.id, [result, ...jobs.filter((job) => job.id !== result.id)]);
    themeVideoList.youtube = [result, ...themeVideoList.youtube.filter((job) => job.id !== result.id)];
    return true;
  }

  function drawDestination(parent, channel, entry) {
    const format = entry.work.shortSourceTitle ? "ショート" : "長尺";
    parent.append(node("p", format + " ・ " + languageName[entry.lang] + " ・ " + (channel
      ? channel.title + " " + (channel.handle || channel.id) : "チャンネル未接続"), "youtube-batch-destination"));
    if (!channel) parent.append(externalLink("/#publishing", "YouTube設定を開く"));
  }

  async function drawPost(entry, detail, runs, channel, header, panel, current) {
    const available = runs.filter((run) => run.editions?.[entry.lang]?.video);
    if (!available.length) {
      panel.append(node("p", "投稿できる完成映像がありません。"));
      return;
    }
    const accepted = detail.accepted?.[entry.lang] || entry.work.accepted?.[entry.lang];
    const run = available.find((item) => item.id === (entry.runId || accepted)) || available[0];
    entry.runId = run.id;
    const edition = run.editions[entry.lang];
    const choice = publishSelect(header, "試行版", "batchRun", available.map((item) => [item.id,
      "試行 " + (item.attempt || runs.length - runs.indexOf(item)) + (item.id === accepted ? "・採用" : "") +
      "　" + (item.plan?.titles?.[entry.lang] || entry.work.title)]), run.id);
    choice.onchange = () => {
      if (blockSwitch()) { choice.value = run.id; return; }
      entry.runId = choice.value;
      openEntry(index);
    };
    const target = {caseId: entry.work.id, runId: run.id, lang: entry.lang};
    const saved = entry.drafts.get(run.id);
    const draft = await api(editionYoutubePath(target));
    if (!current()) return;
    const output = node("div", null, "youtube-batch-receipt");
    const columns = node("div", null, "youtube-batch-review");
    panel.append(output, columns);
    const preview = mountUploadPreview(columns, target, edition, {active:current, initialVariant:saved?.variant});
    const currentJob = () => entry.duplicates.get(run.id) || jobsForRun(entry, run.id)[0];
    const form = mountYoutubeDraft(columns, target, {
      settings, draft: {...draft, ...saved?.draft}, mediaVariant: preview.mediaVariant, compact:true,
      canSubmit: () => Boolean(channel) && !currentJob(),
      announce, reportError,
      onSubmitted: async (result) => {
        const added = registerSubmitted(result, entry, run.id);
        if (!current()) return;
        updateQueue();
        updatePane();
        announce(added && result.status === "queued" ? "YouTubeへの送信を受け付けました。" : "同じ映像の送信記録が見つかりました。");
        await refresh([entry.work.id]);
      },
    });
    isSending = form.isSending;
    stashDraft = () => entry.drafts.set(run.id, {draft:form.readDraft(), variant:preview.mediaVariant.value});
    updatePane = () => {
      output.replaceChildren();
      const job = currentJob();
      if (job) {
        output.append(node("strong", entry.duplicates.has(run.id) ? "同じ映像の送信記録あり" : jobLabel(job)));
        if (job.videoId) output.append(externalLink("https://www.youtube.com/watch?v=" + job.videoId, "YouTubeで確認 ↗"));
        if (job.error) addYoutubeBatchError(output, job.error);
        if (job.caseId === target.caseId && job.runId === target.runId && ["attention", "failed"].includes(job.status) && !job.videoId) {
          output.append(publishingButton("送信を再開", async () => {
            if (!window.confirm("「" + (job.metadata?.title || entry.work.title) + "」の送信を再開しますか？")) return;
            await api(jobYoutubePath(job, "retry"), {});
            await refresh([entry.work.id]);
          }, "quiet small", reportError));
        }
      }
      form.updateAvailability();
    };
    updateQueue();
    updatePane();
  }

  function drawThumbnails(entry, runs, channel, header, panel, current) {
    const jobs = jobsFor(entry);
    const job = jobs.find((item) => item.id === entry.jobId) || jobs.find((item) => item.status === "ready") || jobs[0];
    if (!job) {
      panel.append(node("p", "投稿済み・送信中の動画がありません。"));
      return;
    }
    entry.jobId = job.id;
    const labelForJob = (item) => {
      const index = runs.findIndex((run) => run.id === item.runId);
      return [index >= 0 && "試行 " + (runs[index].attempt || runs.length - index), item.metadata?.title || item.title,
        item.videoId || jobLabel(item)].filter(Boolean).join(" ・ ");
    };
    const jobChoice = publishSelect(header, "対象動画", "batchJob", jobs.map((item) => [item.id, labelForJob(item)]), job.id);
    jobChoice.onchange = () => {
      entry.jobId = jobChoice.value;
      openEntry(index);
    };

    const target = {caseId: entry.work.id, runId: job.runId, lang: entry.lang};
    const media = runs.find((run) => run.id === job.runId)?.editions?.[entry.lang];
    const receipt = node("div", null, "youtube-batch-receipt");
    const manual = node("div");
    const columns = node("div", null, "youtube-batch-review");
    panel.append(receipt, columns, manual);
    const preview = media?.video ? mountUploadPreview(columns, target, media, {active:current, thumbnailOnly:true}) : null;
    const updateThumbnails = mountYoutubeThumbnails(columns, target, preview, channel, () => refresh([entry.work.id]), {isCurrent:current});
    let lastManualState = "";
    updatePane = () => {
      const latest = jobsFor(entry).find((item) => item.id === job.id) || job;
      receipt.replaceChildren(node("strong", thumbnailLabel(latest)));
      jobChoice.selectedOptions[0].textContent = labelForJob(latest);
      if (latest.videoId) {
        receipt.append(externalLink("https://studio.youtube.com/video/" + latest.videoId + "/edit", "YouTube Studio ↗"));
      }
      if (latest.error) addYoutubeBatchError(receipt, latest.error);
      if (channel?.intermediate === false) receipt.append(node("span", "サムネイルの設定にはチャンネルの電話認証が必要です。"));
      else if (awaiting(latest) && latest.status !== "ready") receipt.append(node("span", "YouTubeで処理が完了すると設定できます。"));
      else if (latest.channelId !== channel?.id) receipt.append(node("span", "投稿したチャンネルに接続してください。"));
      updateThumbnails([latest]);
      const available = thumbnailUploadAvailable(latest, channel);
      const manualState = available ? latest.action || "ready" : "";
      if (manualState !== lastManualState) {
        lastManualState = manualState;
        manual.replaceChildren();
        if (available) mountManualYoutubeThumbnail(manual, latest, async (action, payload) => {
          if (!window.confirm("YouTube動画（" + latest.videoId + "）のサムネイルを更新しますか？")) return;
          await api(jobYoutubePath(latest, action), payload);
          if (current()) announce("サムネイルの更新を受け付けました。");
          await refresh([entry.work.id]);
        }, reportError);
      }
    };
    updateQueue();
    updatePane();
  }

  async function openEntry(offset) {
    if (!dialog.open) return;
    if (!entries[offset] || blockSwitch()) { updateQueue(); return; }
    stashDraft?.();
    for (const video of editor.querySelectorAll("video")) clearPlayer(video);
    updatePane = stashDraft = isSending = null;
    const request = ++generation;
    const current = () => dialog.open && request === generation;
    index = offset;
    const entry = entries[index];
    updateQueue();
    reader.scrollTop = 0;
    announce("");
    editor.replaceChildren(node("p", "読み込み中…", "subtle"));
    try {
      const id = entry.work.id;
      const detailPromise = details.has(id) ? Promise.resolve(details.get(id)) : api("/api/cases/" + encodeURIComponent(id));
      const [detail, connection] = await Promise.all([
        detailPromise, settings || api("/api/youtube/settings"), readHistory(id),
      ]);
      if (!current()) return;
      details.set(id, detail);
      settings = connection;
      const runs = [...detail.runs].sort((a, b) => millis(b.created) - millis(a.created));
      const channel = settings.channels?.[entry.lang];
      const itemHeader = node("div", null, "youtube-batch-target");
      itemHeader.append(node("h3", entry.work.title));
      drawDestination(itemHeader, channel, entry);
      const itemPanel = node("div");
      editor.replaceChildren(itemHeader, itemPanel);
      if (thumbnailsOnly) drawThumbnails(entry, runs, channel, itemHeader, itemPanel, current);
      else await drawPost(entry, detail, runs, channel, itemHeader, itemPanel, current);
    } catch (error) {
      if (!current()) return;
      editor.replaceChildren(publishingButton("この版を読み直す", () => openEntry(index), "quiet small", reportError));
      reportError(error);
    }
  }

  dialog.addEventListener("cancel", (event) => { if (blockSwitch()) event.preventDefault(); });
  showThemeVideoBatch(dialog, trigger, () => {
    clearTimeout(poll);
    for (const video of editor.querySelectorAll("video")) clearPlayer(video);
  });
  openEntry(0);
  refresh(works.filter((work) => work.id !== entries[0].work.id).map((work) => work.id));
}


function addYoutubeBatchError(parent, message) {
  parent.append(node("span", message));
  if (message.includes("再接続")) parent.append(externalLink("/#publishing", "YouTube設定を開く"));
}

function placementEnvironmentLabel(environment) {
  return environment === "production" ? "正式" : "β";
}
function placementId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map((item) => item.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join("-");
}
function placementKey(position) {
  return position.kind === "theme" ? "theme" : JSON.stringify([position.kind, position.id, position.revision]);
}
function placementVideoName(entry) {
  return trim(entry?.title || entry?.metadata?.title || entry?.caseTitle);
}
function placementVideoEdition(placement, entries, lang, videoId) {
  const entry = entries.find((item) => item.lang === lang && item.videoId === videoId);
  const observed = placement.videoStatus?.[lang + ":" + videoId]?.edition;
  return {...observed, ...entry, videoId, lang, title: placementVideoName(entry) || placementVideoName(observed),
    thumbnail: entry?.thumbnail || observed?.thumbnail, publishAt: observed ? null : entry?.publishAt};
}
function placementSlotTitle(slot, placement, entries) {
  if (slot.kind === "image") {
    const image = placement.imageCandidates.find((item) => item.id === slot.imageId);
    return image?.images.ja?.alt || image?.images.en?.alt || "テーマ画像";
  }
  const titles = ["ja", "en"].flatMap((lang) => {
    const edition = slot.editions[lang];
    const title = edition && placementVideoName(placementVideoEdition(placement, entries, lang, edition.videoId));
    return title ? [title] : [];
  });
  return titles[0] || (Object.keys(slot.editions).length ? "登録済みの作品" : "新しい作品");
}
function placementVideoInfo(item) {
  const card = node("span", null, "placement-video-info");
  const thumb = node("span", null, "placement-video-thumb");
  const address = safeUrl(item.thumbnail);
  if (address) {
    const url = new URL(address);
    if (url.origin === location.origin || url.origin === "https://i.ytimg.com") {
      const image = node("img");
      image.src = url.href; image.alt = ""; image.loading = "lazy"; image.decoding = "async";
      image.referrerPolicy = "no-referrer";
      image.addEventListener("error", () => image.remove(), {once:true});
      thumb.append(image);
    }
  }
  const title = placementVideoName(item);
  const context = [...new Set([item.themeTitle, item.caseTitle].filter((value) => value && value !== title))];
  const note = [item.format === "short" ? "ショート" : item.format === "landscape" ? "横長" : "",
    item.attempt ? "試行 " + item.attempt : "",
    (item.publishAt ? "公開予約 ・ " + when(item.publishAt) : item.privatePlacement ? "非公開・未予約"
      : youtubeLabels[libraryVideoState(item)] || youtubeLabels[item.privacy]),
    item.source === "existing" ? "YouTubeから登録" : ""].filter(Boolean);
  const copy = node("span", null, "placement-video-copy");
  copy.append(node("strong", title || "登録済みの動画"));
  if (context.length) copy.append(node("small", context.join(" ・ ")));
  if (note.length) copy.append(node("small", note.join(" ・ ")));
  if (!title) copy.append(node("small", item.videoId));
  card.append(thumb, copy);
  return card;
}
function openVideoPicker(trigger, {title, hint, notice, candidates, currentVideo, empty, choose}) {
  const dialog = node("dialog", null, "placement-picker");
  dialog.setAttribute("aria-label", title);
  const body = node("div", null, "placement-picker-body");
  const header = node("header", null, "inline");
  header.append(node("h3", title), publishingButton("閉じる", () => dialog.close(), "quiet small"));
  const field = node("div", null, "placement-picker-search");
  const query = publishInput(field, "作品名・テーマ名で検索", "work", "", "search");
  const results = node("div", null, "placement-picker-results");
  const status = node("small", null, "subtle");
  status.setAttribute("role", "status");
  body.append(header, node("p", hint, "subtle"));
  if (notice) body.append(notice);
  body.append(field, status, results);
  dialog.append(body);

  const fold = (value) => trim(value).normalize("NFKC").toLocaleLowerCase();
  const draw = () => {
    const terms = fold(query.value).split(/\s+/).filter(Boolean);
    const visible = candidates.filter((entry) => {
      const searchText = fold([placementVideoName(entry), entry.caseTitle, entry.themeTitle, entry.videoId].join(" "));
      return terms.every((term) => searchText.includes(term));
    });
    status.textContent = visible.length + "件";
    results.replaceChildren();
    for (const entry of visible) {
      const button = publishingButton(null, () => {
        choose(entry);
        dialog.close();
      }, "placement-picker-option");
      button.setAttribute("aria-pressed", String(entry.videoId === currentVideo));
      button.append(placementVideoInfo(entry));
      results.append(button);
    }
    if (!visible.length) results.append(node("p", candidates.length ? "検索に一致する作品はありません。" : empty, "subtle"));
  };
  query.addEventListener("input", draw);

  let backdropDown = false;
  dialog.addEventListener("pointerdown", (event) => { backdropDown = event.target === dialog; });
  dialog.addEventListener("click", (event) => {
    if (backdropDown && event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => {
    dialog.remove();
    if (trigger.isConnected) trigger.focus({preventScroll:true});
  }, {once:true});
  document.body.append(dialog);
  draw();
  dialog.showModal();
  query.focus();
}
function pendingPlacement(placement, item) {
  return Boolean(placement.supportsPrivateVideos && item?.privatePlacement || placement.supportsScheduledVideos && item?.publishAt);
}
function pendingPlacementEditions(placement, slots, entries) {
  return slots.flatMap((slot) => slot.kind === "video" ? Object.entries(slot.editions).flatMap(([lang, edition]) => {
    const entry = entries.find((item) => item.lang === lang && item.videoId === edition.videoId);
    return pendingPlacement(placement, entry) ? [{slotId:slot.id, lang, videoId:edition.videoId, publishAt:entry.publishAt}] : [];
  }) : []);
}
function placementCommand(environment, placement, slots, pending, action, requestId) {
  return {environment:environment.id, action, requestId, themeId:placement.themeId,
    revision:placement.revision, expectedGeneration:placement.generation, slots,
    checkScheduledVideos:placement.supportsScheduledVideos && pending.some((entry) => entry.publishAt),
    checkPrivateVideos:placement.supportsPrivateVideos && pending.length > 0};
}
function placementVideoNotice(lang, issue) {
  const channel = productionLanguage[lang] + "チャンネル";
  const reconnect = issue === "reconnect";
  const notice = node("p", reconnect
    ? channel + "のGoogle認証が切れているため、確認済みの作品だけを表示しています。"
    : channel + "で一部の作品をYouTubeに照合できませんでした。", "status-box bad");
  notice.append(" ", externalLink("/#publishing", reconnect ? "YouTube設定で再接続" : "YouTube設定を確認"),
    reconnect ? "し、テーマ掲載を再読み込みしてください。" : "してください。");
  return notice;
}
function placementVideoField(parent, placement, lang, slot, entries, issue, editable, changed) {
  const box = node("section", null, "placement-video-field");
  const header = node("div", null, "inline");
  const selected = node("div", null, "placement-video-selected");
  const select = publishingButton("作品を選ぶ", () => {
    const candidates = entries.filter((entry) => entry.lang === lang && entry.videoId
      && (entry.canEmbed || pendingPlacement(placement, entry)))
      .sort((left, right) => Number(right.themeId === placement.themeId) - Number(left.themeId === placement.themeId));
    openVideoPicker(select, {
      title: languageName[lang] + "の掲載作品を選ぶ",
      hint: placement.supportsPrivateVideos
        ? "公開・限定公開と非公開の作品を選べます。非公開の作品は、YouTubeで再生可能になってから表示されます。"
        : placement.supportsScheduledVideos
          ? "公開・限定公開と公開予約中の作品を選べます。予約中の作品はYouTubeで再生可能になってから表示されます。"
          : "YouTubeに投稿・登録済みで、埋め込みできる公開・限定公開の作品が表示されます。",
      notice: issue ? placementVideoNotice(lang, issue) : null,
      candidates, currentVideo: slot.editions[lang]?.videoId,
      empty: "この言語で掲載できる作品はありません。案件の「YouTube投稿」で投稿・登録状況を確認できます。",
      choose: (item) => {
        if (slot.editions[lang]?.videoId === item.videoId) return;
        if (!Object.keys(slot.editions).length && ["landscape", "short"].includes(item.format)) slot.format = item.format;
        slot.editions[lang] = {videoId:item.videoId};
        render();
        changed();
      },
    });
  }, "quiet small");
  select.setAttribute("aria-haspopup", "dialog");
  const remove = publishingButton("外す", () => {
    delete slot.editions[lang];
    render();
    changed();
  }, "quiet small danger-link");
  remove.setAttribute("aria-label", languageName[lang] + "版を外す");
  header.append(node("h4", languageName[lang]), select, remove);
  box.append(header, selected);
  parent.append(box);

  function render() {
    const current = slot.editions[lang]?.videoId;
    select.textContent = current ? "差し替え" : "作品を選ぶ";
    select.setAttribute("aria-label", languageName[lang] + (current ? "版を差し替え" : "の作品を選ぶ"));
    select.hidden = !editable;
    remove.hidden = !current;
    if (!current) {
      selected.replaceChildren(node("p", "掲載しない", "subtle"));
      return;
    }
    const item = placementVideoEdition(placement, entries, lang, current);
    selected.replaceChildren(placementVideoInfo(item));
    if ((item.privatePlacement || item.publishAt) && placement.videoStatus?.[lang + ":" + current]?.state !== "ready") {
      selected.append(node("p", "YouTubeで公開と再生可否を確認できると、このテーマに表示されます。", "subtle"));
    }
    if (/^[A-Za-z0-9_-]{11}$/.test(current)) {
      const link = externalLink("https://www.youtube.com/watch?v=" + current, "YouTubeで確認 ↗");
      link.className = "text-link";
      selected.append(link);
    }
  }
  render();
}
function localPlacementPreview(placement, slots, entries) {
  const slides = {};
  for (const lang of ["ja", "en"]) {
    slides[lang] = slots.flatMap((slot) => {
      if (slot.kind === "image") {
        const image = placement.imageCandidates.find((item) => item.id === slot.imageId && item.eligible)?.images[lang];
        return image ? [{...slot, image}] : [];
      }
      const editions = {};
      for (const language of ["ja", "en"]) {
        const videoId = slot.editions[language]?.videoId;
        if (!videoId) continue;
        const entry = placementVideoEdition(placement, entries, language, videoId);
        editions[language] = {...entry, thumbnail: safeUrl(entry.thumbnail, true)};
      }
      return [{...slot, editions}];
    });
  }
  return {slides};
}
function describePlacementPreview(preview, result, environment, local = false) {
  preview.replaceChildren(node("h2", local ? "制作室での下書きプレビュー" : "テーマ画面での掲載プレビュー"));
  if (local) preview.append(node("p", "掲載先でプレビューを確認できないため、制作室の記録から選んだ作品と並びを表示しています。サイト上での再生や掲載可否は未確認です。", "subtle"));
  let playing = null;
  for (const lang of ["ja", "en"]) {
    preview.append(node("h3", languageName[lang]));
    const clips = result.slides?.[lang] || [];
    const row = node("div", null, "placement-preview");
    for (const slide of clips) {
      const box = node("article");
      if (slide.kind === "image") {
        const url = new URL(slide.image.src, environment.origin);
        if (url.origin === environment.origin) {
          const image = node("img");
          image.loading = "lazy"; image.alt = slide.image.alt; image.src = url.href;
          box.append(image);
        }
        box.append(node("p", slide.image.caption || slide.image.credit));
      } else {
        const actualLang = slide.editions[lang] ? lang : lang === "ja" ? "en" : "ja";
        const edition = slide.editions[actualLang];
        if (!edition) continue;
        if (local) box.append(placementVideoInfo({...edition, format: slide.format}));
        else {
          box.append(node("p", edition.title), node("small", slide.format === "short" ? "ショート" : "横長", "placement-preview-meta"));
          const play = publishingButton("プレイヤーを開く", () => {
            playing?.remove();
            const player = node("iframe");
            player.className = slide.format === "short" ? "placement-player vertical" : "placement-player";
            player.title = edition.title;
            player.referrerPolicy = "strict-origin-when-cross-origin";
            player.allowFullscreen = true;
            player.src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(edition.videoId);
            playing = player;
            box.append(player);
          });
          box.append(play);
        }
        if (actualLang !== lang) box.append(node("small", languageName[actualLang] + "版を表示", "placement-preview-meta"));
        box.append(externalLink("https://www.youtube.com/watch?v=" + edition.videoId, "YouTubeで観る ↗"));
      }
      row.append(box);
    }
    preview.append(clips.length ? row : node("p", "表示できる素材はありません。", "subtle"));
  }
}
function buildPlacementEditor(editor, placement, environment, entries, checkIssues) {
  const original = JSON.stringify(placement.slots);
  const slots = structuredClone(placement.slots);
  const current = placement.latestRevision === placement.revision;
  const preview = node("section");
  const changes = node("div", null, "placement-slots");
  const forms = node("div", null, "placement-forms");
  editor.replaceChildren(node("h2", placement.title),
    node("p", placementEnvironmentLabel(environment.id) + " ・ 公開第" + placement.revision + "版", "overline"),
    changes, forms, preview);
  const previous = node("nav", null, "inline");
  editor.insertBefore(previous, changes);
  const versions = [...new Set([placement.latestRevision, ...(placement.previousPlacements || []).map((item) => item.revision)])]
    .filter((revision) => revision && revision !== placement.revision);
  for (const revision of versions) previous.append(publishingButton("第" + revision + "版の掲載を開く", async () => {
    if (JSON.stringify(slots) !== original && !window.confirm("この配置の編集中の変更を破棄しますか？")) return;
    const data = await api("/api/placement/theme?" + new URLSearchParams({
      environment:environment.id, themeId:placement.themeId, revision
    }));
    buildPlacementEditor(editor, data, environment, entries, checkIssues);
  }, "quiet small"));
  if (!current) {
    previous.append(node("small", "以前の公開版に登録された動画や画像を外せます。", "subtle"));
    forms.hidden = true;
  } else if (versions.length) {
    const last = Math.max(...versions);
    previous.append(publishingButton("第" + last + "版の配置を下書きに取り込む", async () => {
      const before = await api("/api/placement/theme?" + new URLSearchParams({
        environment:environment.id, themeId:placement.themeId, revision:last
      }));
      const targets = new Set(placement.targets.map(placementKey));
      const images = new Set(placement.imageCandidates.filter((image) => image.eligible && !image.coverOnly).map((image) => image.id));
      let skipped = 0;
      for (const slot of before.slots) {
        if (slots.some((entry) => entry.id === slot.id)) continue;
        const positions = slot.positions.filter((position) => targets.has(placementKey(position)));
        if (!positions.length || (slot.kind === "image" && !images.has(slot.imageId))) { skipped++; continue; }
        skipped += slot.positions.length - positions.length;
        slots.push({...slot, positions});
      }
      drawSlots(); refresh();
      notify("旧版の配置を下書きに反映しました。新しい公開版での見え方を確認して保存してください。"
        + (skipped ? " 新しい版で照合できなかった画像・位置 " + skipped + "件は候補に含めていません。" : ""));
    }, "quiet small"));
  }
  const pendingEditions = () => pendingPlacementEditions(placement, slots, entries);
  const changePayload = (action, requestId) =>
    placementCommand(environment, placement, slots, pendingEditions(), action, requestId);
  const check = () => {
    if (slots.some((slot) => !slot.positions.length || (slot.kind === "video" && !Object.keys(slot.editions).length))) {
      throw new Error("すべての掲載枠に表示場所と画像または動画を選んでください。");
    }
  };
  let draftVersion = 0;
  const refresh = () => {
    draftVersion++;
    preview.replaceChildren();
    saveButton.disabled = JSON.stringify(slots) === original;
  };
  function drawSlots() {
    changes.replaceChildren();
    slots.forEach((slot, index) => {
      const article = node("article", null, "placement-slot");
      const head = node("div", null, "inline");
      const heading = node("h3");
      const updateTitle = () => { heading.textContent = (index + 1) + "　" + placementSlotTitle(slot, placement, entries); };
      updateTitle();
      head.append(heading);
      for (const [delta, label] of [[-1,"上へ"], [1,"下へ"]]) {
        const to = index + delta;
        const button = publishingButton(label, () => {
          [slots[index], slots[to]] = [slots[to], slots[index]]; drawSlots(); refresh();
        }, "quiet small");
        if (to < 0 || to >= slots.length) button.disabled = true;
        head.append(button);
      }
      head.append(publishingButton("外す", () => {
        slots.splice(index, 1); drawSlots(); refresh();
      }, "quiet small danger-link"));
      article.append(head);
      const imageCandidate = slot.kind === "image" ? placement.imageCandidates.find((item) => item.id === slot.imageId) : null;
      if (slot.kind === "video") {
        const profile = node("div", null, "placement-video-fields");
        article.append(profile);
        const format = publishSelect(article, "画面の向き", "format", [["landscape", "横長"], ["short", "ショート"]], slot.format);
        format.disabled = !current;
        format.onchange = () => { slot.format = format.value; refresh(); };
        const changed = () => { format.value = slot.format; updateTitle(); refresh(); };
        for (const lang of ["ja", "en"]) {
          placementVideoField(profile, placement, lang, slot, entries, checkIssues[lang], current, changed);
        }
      } else {
        const image = imageCandidate?.images.ja || imageCandidate?.images.en;
        if (image?.credit) article.append(node("small", image.credit));
        if (imageCandidate?.coverOnly) article.append(node("small", "テーマ表紙の既存掲載", "subtle"));
      }
      const coverOnly = imageCandidate?.coverOnly === true;
      const savedPositions = coverOnly ? placement.slots.find((saved) => saved.id === slot.id)?.positions : null;
      const positions = node("details", null, "panel");
      positions.append(node("summary", "表示場所　" + slot.positions.length + "か所"));
      for (const {label, ...position} of placement.targets) {
        const key = placementKey(position);
        const checkbox = publishCheck(positions, position.kind === "theme" ? "テーマ画面の冒頭" : label, "position",
          slot.positions.some((value) => placementKey(value) === key));
        checkbox.disabled = (!current && !checkbox.checked) || (coverOnly && !savedPositions?.some((saved) => placementKey(saved) === key));
        checkbox.onchange = () => {
          slot.positions = slot.positions.filter((entry) => placementKey(entry) !== key);
          if (checkbox.checked) slot.positions.push(position);
          positions.querySelector("summary").textContent = "表示場所　" + slot.positions.length + "か所";
          refresh();
        };
      }
      article.append(positions); changes.append(article);
    });
    if (!slots.length) changes.append(node("p", "この公開版に掲載された素材はありません。", "subtle"));
  }
  const slideImages = placement.imageCandidates.filter((image) => !image.coverOnly);
  const selector = publishSelect(forms, "スライドに追加する画像（任意）", "image", [["", "画像を選ぶ"],
    ...slideImages.sort((left,right) => Number(right.origin === "licensed") - Number(left.origin === "licensed")).map((item) => [item.id, (item.images.ja?.alt || item.images.en?.alt || item.id) +
      (item.eligible ? "" : "（表示条件の確認が必要）")])]);
  for (const item of slideImages.filter((entry) => !entry.eligible)) {
    const row = [...selector.options].find((entry) => entry.value === item.id);
    if (row) row.disabled = true;
  }
  forms.append(publishingButton("画像を追加", () => {
    if (!selector.value) throw new Error("掲載する画像を選んでください。");
    slots.push({id:placementId(), kind:"image", imageId:selector.value, positions:[{kind:"theme"}]});
    drawSlots(); refresh();
  }), publishingButton("日英の動画枠を追加", () => {
    slots.push({id:placementId(), kind:"video", format:"landscape", editions:{}, positions:[{kind:"theme"}]});
    drawSlots(); refresh();
  }));
  const footer = node("div", null, "actions");
  editor.insertBefore(footer, preview);
  footer.append(publishingButton("掲載プレビュー", async () => {
    check();
    const version = draftVersion;
    try {
      const result = await api("/api/placement/theme", changePayload("preview", placementId()));
      if (version === draftVersion && preview.isConnected) {
        describePlacementPreview(preview, result, environment);
        if (pendingEditions().length) preview.append(node("p", "非公開の動画は、YouTubeで再生可能になると表示されます。", "subtle"));
      }
    } catch (error) {
      if (error.code !== "VIDEO_VERIFICATION_UNAVAILABLE" && error.status !== 503) throw error;
      if (version === draftVersion && preview.isConnected) {
        describePlacementPreview(preview, localPlacementPreview(placement, slots, entries), environment, true);
      }
    }
  }));
  let lastRequest = {};
  const saveButton = publishingButton("この公開版に掲載を反映", async () => {
    check();
    let message = placementEnvironmentLabel(environment.id) + "の「" + placement.title + "」第" + placement.revision
      + "版にこの配置を反映しますか？ 限定公開の動画もテーマの訪問者が視聴できます。";
    const pending = pendingEditions();
    if (pending.length) {
      message += "\n非公開の動画は、YouTubeで再生可能になると表示されます。";
      if (pending.some(({slotId, lang, videoId}) => {
        const old = placement.slots.find((slot) => slot.id === slotId)?.editions?.[lang]?.videoId;
        return old && old !== videoId;
      })) message += "\n差し替え元の動画は、この保存で掲載から外れます。";
    }
    if (!window.confirm(message)) return;
    const stateKey = JSON.stringify(slots);
    if (lastRequest.key !== stateKey) lastRequest = {key: stateKey, id: placementId()};
    const updated = await api("/api/placement/theme", changePayload("save", lastRequest.id));
    buildPlacementEditor(editor, updated, environment, entries, checkIssues);
    notify(pending.length ? "掲載設定を保存しました。非公開の動画はYouTubeで再生可能になると表示されます。"
      : "公開テーマの掲載内容を更新しました。");
  }, "primary small");
  footer.append(saveButton);
  drawSlots(); refresh();
}
async function placementWorks(entries) {
  // An already running production keeps the previous server process until its render finishes.
  const needsDetail = entries.filter((item) => item.videoId && item.caseId &&
    (!placementVideoName(item) || (item.runId && !item.attempt)));
  const ids = [...new Set(needsDetail.map((item) => item.caseId))];
  const details = new Map(await Promise.all(ids.map(async (id) =>
    [id, await api("/api/cases/" + encodeURIComponent(id)).catch(() => null)])));
  return entries.map((item) => {
    const detail = details.get(item.caseId);
    if (!detail || (placementVideoName(item) && item.attempt)) return item;
    const index = detail.runs.findIndex((run) => run.id === item.runId);
    const run = detail.runs[index];
    return {...item, title: placementVideoName(item) || run?.plan?.titles?.[item.lang] || detail.title, themeTitle:detail.themeTitle,
      themeId:detail.themeId, format:detail.shortSource ? "short" : "landscape",
      attempt:item.attempt || run?.attempt || (index < 0 ? null : detail.runs.length - index),
      thumbnail:item.thumbnail || run?.editions?.[item.lang]?.contactSheet};
  });
}
async function loadPlacementCandidates() {
  const videos = await api("/api/placement/videos").catch(async (error) => {
    if (error.status !== 404) throw error;
    const delivery = await api("/api/publication/status");
    return {items: delivery.youtube};
  });
  return {...videos, items:await placementWorks(videos.items)};
}

async function readBatchPlacement(environment, group) {
  const find = async (q) => {
    const {themes} = await api("/api/placement/themes?" + new URLSearchParams({environment:environment.id, q}));
    return themes.find((theme) => theme.id === group.id);
  };
  const match = await find(group.title.slice(0, 200)) || await find("");
  const revision = match?.revision || group.revision;
  if (!revision) throw new Error("この掲載先に同じIDの公開テーマがありません。");
  const read = (rev) => api("/api/placement/theme?" + new URLSearchParams({
    environment:environment.id, themeId:group.id, revision:rev,
  }));
  let placement = await read(revision);
  if (placement.latestRevision && placement.latestRevision !== revision) placement = await read(placement.latestRevision);
  if (placement.themeId !== group.id || !placement.latestRevision || placement.latestRevision !== placement.revision) {
    throw new Error("この掲載先で同じテーマの公開最新版を確認できません。");
  }
  return placement;
}

function batchPlacementRows(group, placement, entries, draft) {
  const openings = placement.slots.filter((slot) => slot.kind === "video" && slot.positions.some((position) => position.kind === "theme"));
  const placed = {ja:new Set(), en:new Set()};
  for (const slot of openings) {
    for (const [lang, edition] of Object.entries(slot.editions)) placed[lang].add(edition.videoId);
  }
  return group.works.map((work) => {
    const items = entries.filter((item) => item.caseId === work.id && item.themeId === group.id && item.videoId);
    const format = items.find((item) => ["short", "landscape"].includes(item.format))?.format ||
      (work.shortSourceTitle ? "short" : "landscape");
    const owns = (lang, edition) => items.some((item) => item.lang === lang && item.videoId === edition.videoId);
    const reusable = openings.filter((slot) => slot.format === format && slot.positions.length === 1 &&
      Object.entries(slot.editions).every(([lang, edition]) => owns(lang, edition)));
    const existing = reusable.length === 1 ? reusable[0] : null;
    if (!draft.ids.has(work.id) || placement.slots.some((slot) => slot.id === draft.ids.get(work.id))) {
      draft.ids.set(work.id, placementId());
    }
    const editions = ["ja", "en"].map((lang) => {
      const current = items.filter((item) => item.lang === lang && placed[lang].has(item.videoId));
      const choices = items.filter((item) => item.lang === lang && item.format === format &&
        !placed[lang].has(item.videoId) && (item.canEmbed || pendingPlacement(placement, item)))
        .sort((a, b) => Number(b.runId === work.accepted?.[lang]) - Number(a.runId === work.accepted?.[lang]) ||
          (b.attempt || 0) - (a.attempt || 0) || Number(Boolean(b.canEmbed)) - Number(Boolean(a.canEmbed)));
      const key = work.id + ":" + lang;
      const saved = draft.choices.get(key);
      const selected = saved === undefined ? (current.length ? "" : choices[0]?.videoId || "")
        : choices.some((item) => item.videoId === saved) ? saved : "";
      return {lang, key, current, choices, selected};
    });
    return {work, format, existing, slotId:draft.ids.get(work.id), editions};
  });
}

function openThemePlacementBatch(trigger, works) {
  const catalog = new Map(themeVideoList.themes.map((theme) => [theme.id, theme]));
  const byTheme = new Map();
  for (const work of works) {
    if (!work.themeId) continue;
    if (!byTheme.has(work.themeId)) {
      const theme = catalog.get(work.themeId);
      byTheme.set(work.themeId, {id:work.themeId, title:theme?.title || work.themeTitle || work.title,
        revision:theme?.revision || work.revision, works:[]});
    }
    byTheme.get(work.themeId).works.push(work);
  }
  const groups = [...byTheme.values()];
  if (!groups.length) return;

  const dialog = node("dialog", null, "youtube-batch placement-batch");
  const heading = node("h2", "テーマ掲載");
  heading.id = "placement-batch-heading";
  dialog.setAttribute("aria-labelledby", heading.id);
  const header = node("header", null, "youtube-batch-header");
  const destination = publishSelect(header, "掲載先", "placementBatchEnvironment", []);
  header.prepend(heading, node("span", groups.length + "テーマ", "subtle"));
  const notice = node("p", null, "youtube-batch-notice subtle");
  notice.setAttribute("role", "status");
  const tell = (message) => { if (dialog.open) notice.textContent = message; };
  const report = (error) => tell(error.message);
  const refresh = publishingButton("読み直す", () => load(), "quiet small", report);
  const close = publishingButton("閉じる", () => { if (!busy) dialog.close(); }, "quiet small", report);
  close.autofocus = true;
  header.append(refresh, close);
  const content = node("div", null, "youtube-batch-content");
  const queue = node("ol", null, "youtube-batch-queue");
  queue.setAttribute("aria-label", "掲載先のテーマ");
  const reader = node("section", null, "youtube-batch-reader");
  content.append(queue, reader);
  dialog.append(header, notice, content);

  let environments = [];
  let videos;
  let index = 0;
  let sequence = 0;
  let busy = false;
  let loading = false;
  const drafts = new Map();
  const stateKey = (group) => destination.value + ":" + group.id;
  const queueButtons = groups.map((group, offset) => {
    const item = node("li");
    const button = node("button", null, "youtube-batch-row");
    button.type = "button";
    button.onclick = () => open(offset);
    const title = node("span", group.title, "youtube-batch-row-title");
    title.title = group.title;
    const status = node("span", null, "youtube-batch-row-status");
    button.append(node("span", group.works.length + "件", "subtle"), title, status);
    item.append(button);
    queue.append(item);
    return {button, status};
  });
  function updateQueue() {
    destination.disabled = busy || loading || !environments.length;
    refresh.disabled = busy || loading;
    close.disabled = busy;
    queueButtons.forEach(({button, status}, offset) => {
      button.disabled = busy || loading || !environments.length;
      button.setAttribute("aria-current", offset === index ? "true" : "false");
      status.textContent = drafts.get(stateKey(groups[offset]))?.status || "未確認";
    });
  }

  function draw(group, placement, environment, draft) {
    const rows = batchPlacementRows(group, placement, videos.items, draft);
    const current = node("header", null, "youtube-batch-target");
    current.append(node("h3", placement.title), node("p", placementEnvironmentLabel(environment.id) +
      " ・ テーマ公開第" + placement.revision + "版 ・ テーマ画面の冒頭", "youtube-batch-destination"));
    reader.replaceChildren(current);
    const form = node("div", null, "placement-batch-rows");
    const controls = [];
    for (const row of rows) {
      const line = node("div", null, "placement-batch-row");
      const detail = node("div", null, "placement-batch-work");
      detail.append(node("strong", row.work.title), node("small", row.format === "short" ? "ショート" : "長尺", "subtle"));
      line.append(detail);
      for (const edition of row.editions) {
        const field = node("div", null, "placement-batch-language");
        const only = edition.current.length === 1 ? edition.current[0] : null;
        const keep = only?.attempt ? "掲載中の試行 " + only.attempt + " を維持" : "掲載中の動画を維持";
        const select = publishSelect(field, languageName[edition.lang], edition.key, [
          ["", edition.current.length ? keep : "追加しない"],
          ...edition.choices.map((item) => [item.videoId, [
            item.attempt && "試行 " + item.attempt,
            item.publishAt ? "公開予約" : item.privatePlacement ? "非公開" : youtubeLabels[item.privacy],
            placementVideoName(item) || item.videoId,
          ].filter(Boolean).join(" ・ ")]),
        ], edition.selected);
        select.setAttribute("aria-label", row.work.title + "の" + languageName[edition.lang] + "版");
        select.disabled = !edition.choices.length;
        select.onchange = () => {
          edition.selected = select.value;
          draft.choices.set(edition.key, select.value);
          preview.replaceChildren();
          update();
        };
        for (const item of edition.current) {
          const caption = node("small", null, "placement-current");
          caption.append(node("strong", "掲載中 · " + (item.attempt ? "試行 " + item.attempt : "試行番号不明")));
          const link = externalLink("https://www.youtube.com/watch?v=" + encodeURIComponent(item.videoId),
            placementVideoName(item) || item.videoId);
          link.className = "text-link";
          caption.append(link);
          field.append(caption);
        }
        if (!edition.current.length && !edition.choices.length) field.append(node("small", "掲載できる動画なし", "subtle"));
        controls.push({select, edition});
        line.append(field);
      }
      form.append(line);
    }
    reader.append(form);
    for (const lang of ["ja", "en"]) {
      if (videos.checkIssues?.[lang]) reader.append(placementVideoNotice(lang, videos.checkIssues[lang]));
    }
    if (videos.scheduleCheckFailed && !Object.keys(videos.checkIssues || {}).length) {
      reader.append(node("p", "一部の動画をYouTubeで確認できませんでした。", "status-box bad"));
    }

    const footer = node("div", null, "placement-batch-actions");
    const summary = node("span", null, "subtle");
    summary.setAttribute("role", "status");
    const preview = node("section", null, "placement-batch-preview");
    function plan() {
      const slots = structuredClone(placement.slots);
      const changed = new Set();
      let added = 0, replaced = 0;
      for (const row of rows) {
        const selected = row.editions.filter((edition) => edition.selected);
        if (!selected.length) continue;
        const slot = row.existing ? slots.find((item) => item.id === row.existing.id)
          : {id:row.slotId, kind:"video", format:row.format, positions:[{kind:"theme"}], editions:{}};
        for (const {lang, selected:videoId} of selected) {
          if (slot.editions[lang]) replaced++;
          else added++;
          slot.editions[lang] = {videoId};
          changed.add(lang + ":" + videoId);
        }
        if (!row.existing) slots.push(slot);
      }
      return {slots, added, replaced, changed};
    }
    let previewButton, save;
    function update() {
      const result = plan();
      const count = result.added + result.replaced;
      const full = result.slots.length > 48;
      const available = rows.some((row) => row.editions.some((edition) => edition.choices.length || edition.current.length));
      draft.status = full ? "枠の上限" : count ? "反映待ち" : draft.saved ? "反映済み" : available ? "変更なし" : "候補なし";
      summary.textContent = full ? "この版には掲載枠を48件まで設定できます。" :
        count ? ["追加 " + result.added + "本", "差し替え " + result.replaced + "本"].join(" ／ ") :
          available ? "追加・差し替えはありません。" : "選択した作品に掲載可能な動画がありません。";
      previewButton.disabled = busy || !count || full;
      save.disabled = busy || !count || full;
      for (const {select, edition} of controls) select.disabled = busy || !edition.choices.length;
      updateQueue();
    }
    async function apply(action) {
      const {slots, added, replaced, changed} = plan();
      if (busy || !(added + replaced) || slots.length > 48) return;
      const pending = pendingPlacementEditions(placement, slots, videos.items);
      const stages = pending.some((entry) => changed.has(entry.lang + ":" + entry.videoId));
      let request = placementId();
      if (action === "save") {
        const message = placementEnvironmentLabel(environment.id) + "の「" + placement.title + "」公開第" + placement.revision +
          "版の冒頭に、" + summary.textContent + "を反映しますか？" +
          (replaced ? "\n差し替え元の動画は冒頭の該当枠から外れます。" : "") +
          "\n限定公開の動画もテーマの訪問者が視聴できます。" +
          (stages ? "\n非公開の動画は、YouTubeで再生可能になってから表示されます。" : "");
        if (!window.confirm(message)) return;
        const key = JSON.stringify([placement.revision, placement.generation, slots]);
        if (draft.request?.key !== key) draft.request = {key, id:request};
        request = draft.request.id;
      }
      busy = true;
      update();
      tell(action === "save" ? "掲載先に保存中…" : "掲載プレビューを確認中…");
      let updated;
      try {
        const result = await api("/api/placement/theme", placementCommand(environment, placement, slots, pending, action, request));
        if (action === "save") {
          if (result.themeId !== group.id || result.revision !== placement.revision || result.generation <= placement.generation) {
            throw new Error("保存後の掲載版を確認できません。掲載設定を読み直してください。");
          }
          updated = result;
          draft.saved = true;
          draft.request = null;
          for (const {edition} of controls) draft.choices.set(edition.key, "");
          const publication = await api("/api/publication/status").catch(() => null);
          if (publication) themeVideoList.placements = publication.placements;
          tell(stages ? "掲載設定を保存しました。非公開の動画は再生可能になってから表示されます。" : "テーマ掲載を反映しました。");
        } else if (dialog.open) {
          describePlacementPreview(preview, result, environment);
          if (stages) preview.append(node("p", "非公開の動画は、YouTubeで再生可能になると表示されます。", "subtle"));
          tell("");
        }
      } catch (error) {
        if (action === "preview" && dialog.open && (error.code === "VIDEO_VERIFICATION_UNAVAILABLE" || error.status === 503)) {
          describePlacementPreview(preview, localPlacementPreview(placement, slots, videos.items), environment, true);
          tell("");
        } else {
          report(error);
        }
      } finally {
        busy = false;
        if (dialog.open) {
          if (updated && updated.latestRevision === updated.revision) draw(group, updated, environment, draft);
          else if (updated) open(index);
          else update();
        }
      }
    }
    // These buttons use the form's availability after every request, including failures.
    previewButton = node("button", "掲載プレビュー", "secondary small");
    save = node("button", "このテーマに反映", "primary small");
    previewButton.type = save.type = "button";
    previewButton.onclick = () => apply("preview");
    save.onclick = () => apply("save");
    footer.append(summary, previewButton, save);
    reader.append(footer, preview);
    update();
  }

  async function open(offset) {
    if (busy || loading || !dialog.open || !environments.length) return;
    const request = ++sequence;
    index = offset;
    const group = groups[index];
    const environment = environments.find((item) => item.id === destination.value);
    const key = stateKey(group);
    const draft = drafts.get(key) || {choices:new Map(), ids:new Map()};
    drafts.set(key, draft);
    reader.scrollTop = 0;
    reader.replaceChildren(node("p", "掲載設定を読み込み中…", "subtle"));
    tell("");
    updateQueue();
    try {
      const placement = await readBatchPlacement(environment, group);
      if (dialog.open && request === sequence) draw(group, placement, environment, draft);
    } catch (error) {
      if (!dialog.open || request !== sequence) return;
      draft.status = "要確認";
      reader.replaceChildren(node("h3", group.title), node("p", error.message, "subtle"));
      updateQueue();
    }
  }

  async function load() {
    if (busy || loading) return;
    loading = true;
    ++sequence;
    updateQueue();
    tell("掲載先と動画を確認中…");
    reader.replaceChildren();
    try {
      const [settings, candidates] = await Promise.all([api("/api/placement/settings"), loadPlacementCandidates()]);
      if (!dialog.open) return;
      videos = candidates;
      const selected = destination.value;
      environments = settings.environments.filter((item) => item.configured);
      destination.replaceChildren(...environments.map((item) => option(item.id, placementEnvironmentLabel(item.id))));
      destination.value = environments.some((item) => item.id === selected) ? selected
        : environments.find((item) => item.id === "production")?.id || environments[0]?.id || "";
      if (!environments.length) throw new Error("制作室の掲載先接続を確認してください。");
    } catch (error) {
      environments = [];
      destination.replaceChildren();
      report(error);
      return;
    } finally {
      loading = false;
      updateQueue();
    }
    await open(index);
  }

  destination.onchange = () => open(index);
  dialog.addEventListener("cancel", (event) => { if (busy) event.preventDefault(); });
  showThemeVideoBatch(dialog, trigger);
  load();
}


async function openPlacementDesk(version = state.routeVersion) {
  const [settings, videos] = await Promise.all([api("/api/placement/settings"), loadPlacementCandidates()]);
  const works = videos.items;
  if (version !== state.routeVersion) return;
  const desk = $("placement-desk"), lookup = node("form", null, "placement-search");
  const results = node("div", null, "placement-results"), editor = node("div");
  const checkIssues = videos.checkIssues || {};
  desk.replaceChildren(lookup);
  for (const lang of ["ja", "en"]) {
    if (checkIssues[lang]) desk.append(placementVideoNotice(lang, checkIssues[lang]));
  }
  if (videos.scheduleCheckFailed && !Object.keys(checkIssues).length) {
    desk.append(node("p", "一部の非公開動画をYouTubeで確認できませんでした。対象チャンネルの接続を確認してください。", "subtle"));
  }
  desk.append(results, editor);
  const environment = publishSelect(lookup, "掲載先", "environment",
    settings.environments.map((item) => [item.id, placementEnvironmentLabel(item.id) + " ・ " + new URL(item.origin).hostname]), "production");
  const query = publishInput(lookup, "公開テーマ名", "query", placementTarget?.title || "", "search");
  query.maxLength = 200;
  const search = async () => {
    const sequence = ++placementVersion;
    const targetEnv = settings.environments.find((item) => item.id === environment.value);
    results.replaceChildren(); editor.replaceChildren();
    if (!targetEnv.configured) {
      results.append(node("p", "この環境の掲載用接続が未設定です。配備手順の掲載用トークンを設定してください。", "subtle"));
      return;
    }
    const found = await api("/api/placement/themes?" + new URLSearchParams({environment: targetEnv.id, q: trim(query.value)}));
    if (version !== state.routeVersion || sequence !== placementVersion) return;
    for (const theme of found.themes) {
      results.append(publishingButton(theme.title + " ・ 第" + theme.revision + "版", async () => {
        const read = ++placementVersion;
        const data = await api("/api/placement/theme?" + new URLSearchParams({environment:targetEnv.id, themeId:theme.id, revision:theme.revision}));
        if (version === state.routeVersion && read === placementVersion) {
          buildPlacementEditor(editor, data, targetEnv, works, checkIssues);
          if (!data.supportsPrivateVideos && works.some((item) => item.privatePlacement && !item.publishAt)) {
            editor.append(node("p", data.supportsScheduledVideos
              ? "この掲載先では、公開予約を設定すると非公開の動画を選べます。"
              : "この掲載先では、非公開の動画は公開後に選べます。", "subtle"));
          }
        }
      }));
    }
    if (!found.themes.length) results.append(node("p", "一致する公開テーマがありません。", "subtle"));
  };
  lookup.append(publishingButton("検索", search));
  lookup.onsubmit = (event) => { event.preventDefault(); search().catch((error) => notify(error.message, true)); };
  environment.onchange = () => search().catch((error) => notify(error.message, true));
  view("placements"); document.title = "テーマ掲載 | Plunode 映像制作室";
  await search();
}
