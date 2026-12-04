"use strict";

const scheduleFormats = {all:"すべて", landscape:"長尺", short:"ショート"};
const scheduleStatuses = {scheduled:"公開予定", private:"非公開・未予約", public:"公開済み", unlisted:"限定公開",
  unposted:"未投稿", pending:"確認・処理中", missing:"YouTubeで確認できない"};
const scheduleRunStatuses = {running:"作成中", planned:"予定案を作成", no_changes:"変更なし", failed:"失敗", interrupted:"中断"};
const defaultScheduleFilter = "active";
const compactSchedule = matchMedia("(max-width: 670px)");
const scheduleDesk = {lang:"ja", format:"all", filter:defaultScheduleFilter, timer:null, refreshing:false, channels:{}};
const scheduleModelKey = "youtube-schedule:model";
let scheduleModelChoice = "";
try { scheduleModelChoice = localStorage.getItem(scheduleModelKey) || ""; }
catch {}

for (const lang of ["ja", "en"]) {
  let saved = {};
  try { saved = JSON.parse(sessionStorage.getItem("youtube-schedule:" + lang) || "{}"); }
  catch {}
  scheduleDesk.channels[lang] = {data:null, changes:saved.changes || {}, pending:saved.pending || {},
    errors:{}, prompt:"", message:"", busy:false, planning:false, request:0,
    history:{items:null, nextBefore:null, open:false, error:false, request:0}};
}
function saveScheduleDraft(lang) {
  const {changes, pending} = scheduleDesk.channels[lang];
  try { sessionStorage.setItem("youtube-schedule:" + lang, JSON.stringify({changes, pending})); }
  catch {}
}
function scheduleWhen(value) {
  const stamp = Date.parse(value || "");
  return Number.isFinite(stamp) ? new Date(stamp + 9 * 3600_000).toISOString().slice(0,16) : "";
}
async function loadYoutubeScheduleHistory(lang, version, before = null) {
  const history = scheduleDesk.channels[lang].history;
  const request = ++history.request;
  const path = "/api/youtube/schedule/" + lang + "/history";
  try {
    const result = await api(before === null ? path : path + "?before=" + before);
    if (request !== history.request) return;
    history.items = before === null ? result.items : history.items.concat(result.items);
    history.nextBefore = result.nextBefore;
    history.error = false;
  } catch {
    if (request !== history.request) return;
    history.error = true;
  }
  if (version === state.routeVersion && lang === scheduleDesk.lang && !$("youtube-schedule-view").hidden) {
    drawYoutubeScheduleHistory(lang, version);
  }
}
function reuseSchedulePrompt(item, lang, version) {
  const local = scheduleDesk.channels[lang];
  local.prompt = item.prompt;
  local.plannerOpen = true;
  scheduleDesk.format = item.format;
  drawYoutubeSchedule(version);
  $("youtube-schedule-desk").querySelector('[name="schedulePrompt"]')?.focus();
}
function drawYoutubeScheduleHistory(lang, version) {
  const local = scheduleDesk.channels[lang];
  const history = local.history;
  const body = $("youtube-schedule-history");
  const latest = history.items?.[0];
  const reuse = $("youtube-schedule-reuse");
  if (reuse) {
    reuse.hidden = !latest;
    reuse.disabled = local.planning;
  }
  const expanded = new Set(Array.from(body.querySelectorAll("details[open]"), run => run.dataset.runId));
  body.replaceChildren();
  if (!history.items?.length && !history.error) {
    body.append(node("p", history.items ? "実行履歴はまだありません。" : "実行履歴を読み込み中…", "subtle"));
  }
  for (const item of history.items || []) {
    const run = node("details", null, "schedule-history-run");
    run.dataset.runId = item.id;
    run.open = expanded.has(run.dataset.runId);
    const date = node("time", scheduleWhen(item.created).replace("T", " ") + " JST");
    date.dateTime = item.created;
    const summary = node("summary");
    const count = item.changeCount > 0 ? " " + item.changeCount + "件" : "";
    summary.append(date, " ・ " + scheduleFormats[item.format] + " ・ " + scheduleRunStatuses[item.status] + count);
    run.append(summary, node("p", item.prompt, "schedule-history-prompt"));
    if (item.message) run.append(node("p", item.message, "subtle"));
    const restore = publishingButton("入力欄に戻す", () => reuseSchedulePrompt(item, lang, version), "quiet small");
    restore.disabled = !local.data || local.planning;
    run.append(restore);
    body.append(run);
  }
  if (history.error) {
    body.append(node("p", "実行履歴を読み込めませんでした。", "subtle"),
      publishingButton("履歴を再読み込み", () => loadYoutubeScheduleHistory(lang, version), "quiet small"));
  } else if (history.nextBefore !== null) {
    body.append(publishingButton("前の履歴を表示", () => loadYoutubeScheduleHistory(lang, version, history.nextBefore), "quiet small"));
  }
}
function appendYoutubeScheduleHistory(tools, lang, version) {
  const history = scheduleDesk.channels[lang].history;
  const panel = node("details", null, "panel schedule-tool");
  panel.open = history.open;
  panel.ontoggle = () => { if (panel.isConnected) history.open = panel.open; };
  const body = node("div", null, "panel-body");
  body.id = "youtube-schedule-history";
  panel.append(node("summary", "プロンプトの実行履歴"), body);
  tools.append(panel);
  drawYoutubeScheduleHistory(lang, version);
}
function scheduleStatus(item) {
  if (item.status === "unposted" || item.status === "missing") return item.status;
  if (!item.observed || item.status !== "ready") return "pending";
  if (item.privacy === "private" && item.publishAt) return "scheduled";
  return scheduleStatuses[item.privacy] ? item.privacy : "pending";
}
function isRecordedMissing(item) {
  return item.status === "missing" && item.recordedStatus === "missing";
}
function availableScheduleChanges(local) {
  return Object.values(local.changes).filter(change => !local.pending[change.id]);
}
function scheduleDraftDates(local) {
  return availableScheduleChanges(local).map(({id, publishAt}) => ({id, publishAt}));
}
function readScheduleResult(lang) {
  const local = scheduleDesk.channels[lang];
  for (const [id, change] of Object.entries(local.pending)) {
    const item = local.data.items.find(entry => entry.id === id);
    if (item?.action === "schedule" || (local.data.readError && !item?.observed && !item?.error)) continue;
    if (item?.observed && (item.publishAt === change.publishAt || (item.status === "ready" && item.privacy === "public"))) {
      if (local.changes[id]?.publishAt === change.publishAt) delete local.changes[id];
      delete local.errors[id];
    } else if (item?.error) {
      delete local.errors[id];
    } else {
      local.errors[id] = "YouTubeの公開予定を確認できませんでした。最新の状態を読み直してください。";
    }
    delete local.pending[id];
  }
  for (const item of local.data.items) {
    if (item.observed && !local.pending[item.id] && (isRecordedMissing(item) || scheduleStatus(item) === "public" ||
        item.publishAt && local.changes[item.id]?.publishAt === item.publishAt)) {
      delete local.changes[item.id];
      delete local.errors[item.id];
    }
  }
  saveScheduleDraft(lang);
}
async function loadYoutubeSchedule(lang, version, refresh = false) {
  const local = scheduleDesk.channels[lang];
  const request = ++local.request;
  const path = "/api/youtube/schedule/" + lang;
  const data = refresh ? await api(path + "/refresh", {}) : await api(path);
  if (version !== state.routeVersion || request !== local.request) return;
  local.data = data;
  readScheduleResult(lang);
  if (lang === scheduleDesk.lang) {
    drawYoutubeSchedule(version);
    watchYoutubeSchedule(lang, version);
  } else {
    const tab = $("youtube-schedule-desk").querySelector('[data-schedule-lang="' + lang + '"]');
    if (tab) tab.textContent = scheduleChannelLabel(lang, local);
  }
  return data;
}
async function refreshYoutubeChannels(version) {
  scheduleDesk.refreshing = true;
  try {
    const results = await Promise.allSettled(["ja", "en"].map(lang => loadYoutubeSchedule(lang, version, true)));
    if (version !== state.routeVersion) return;
    const queued = results.reduce((count, result) => count + (result.value?.queuedMissing || 0), 0);
    const failed = results.some(result => result.status === "rejected" || result.value?.readError);
    if (failed) notify("一部のチャンネルを更新できませんでした。各タブの接続状況を確認してください。", true);
    else notify(queued ? "YouTubeで見つからなかった" + queued + "件の照合を受け付けました。" : "日英チャンネルの公開状態を更新しました。");
  } finally {
    scheduleDesk.refreshing = false;
    if (version === state.routeVersion) drawYoutubeSchedule(version);
  }
}
function watchYoutubeSchedule(lang, version) {
  clearTimeout(scheduleDesk.timer);
  const local = scheduleDesk.channels[lang];
  const pending = local.data?.items.filter(item => item.action === "sync" || !local.data.readError &&
    (item.action === "schedule" || local.pending[item.id])) || [];
  if (!pending.length) return;
  scheduleDesk.timer = setTimeout(async () => {
    if (version !== state.routeVersion || lang !== scheduleDesk.lang) return;
    try {
      const result = await api("/api/youtube/schedule/" + lang + "?progress=1");
      if (version !== state.routeVersion || lang !== scheduleDesk.lang) return;
      if (pending.some(item => result.items.find(job => job.id === item.id)?.action !== (item.action || "schedule"))) {
        await loadYoutubeSchedule(lang, version);
      } else watchYoutubeSchedule(lang, version);
    } catch (error) {
      notify(error.message, true);
    }
  }, 3500);
}
async function openYoutubeSchedule(version) {
  view("youtube-schedule");
  document.title = "YouTube公開管理 | Plunode 映像制作室";
  drawYoutubeSchedule(version);
  const lang = scheduleDesk.lang;
  const other = lang === "ja" ? "en" : "ja";
  loadYoutubeScheduleHistory(lang, version);
  const primary = loadYoutubeSchedule(lang, version);
  if (!scheduleDesk.channels[other].data) {
    loadYoutubeSchedule(other, version).catch(() => {});
  }
  await primary;
}

function scheduleChannelLabel(lang, local) {
  const count = local.data?.items.filter(item => scheduleStatus(item) === "scheduled").length;
  return languageName[lang] + (count === undefined || local.data.readError ? "" : "　予定 " + count);
}
function drawYoutubeSchedule(version) {
  const lang = scheduleDesk.lang;
  const local = scheduleDesk.channels[lang];
  const desk = $("youtube-schedule-desk");
  const tabs = node("div", null, "schedule-tabs inline");
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", "言語チャンネル");
  for (const language of ["ja", "en"]) {
    const channel = scheduleDesk.channels[language];
    const tab = publishingButton(scheduleChannelLabel(language, channel), async () => {
      if (language === lang) return;
      scheduleDesk.lang = language;
      clearTimeout(scheduleDesk.timer);
      drawYoutubeSchedule(version);
      loadYoutubeScheduleHistory(language, version);
      await loadYoutubeSchedule(language, version);
    }, "quiet small");
    tab.setAttribute("aria-pressed", String(lang === language));
    tab.dataset.scheduleLang = language;
    tabs.append(tab);
  }
  const reload = publishingButton(scheduleDesk.refreshing ? "更新中…" : "日英を更新",
    () => refreshYoutubeChannels(version), "quiet small");
  reload.setAttribute("aria-label", scheduleDesk.refreshing ? "更新中（YouTube）" : "日英を更新（YouTube）");
  reload.disabled = scheduleDesk.refreshing;
  const toolbar = node("div", null, "schedule-toolbar");
  toolbar.append(tabs, reload);
  desk.replaceChildren(toolbar);
  if (!local.data) {
    desk.append(node("p", "YouTubeの公開状態を読み込み中", "subtle"));
    const tools = node("div", null, "schedule-tools");
    desk.append(tools);
    appendYoutubeScheduleHistory(tools, lang, version);
    return;
  }
  const {items, channel, readError} = local.data;
  if (!channel || !channel.manage) {
    const settings = node("a", "YouTube設定");
    settings.href = "#publishing";
    desk.append(node("p", channel ? "公開予約の反映にはチャンネルの管理権限が必要です。" : "チャンネルの接続が必要です。", "subtle"), settings);
  }
  if (readError) desk.append(node("p", readError, "notice error"));
  const filters = node("div", null, "schedule-toolbar schedule-filters");
  const formats = node("div", null, "schedule-formats inline");
  formats.setAttribute("role", "group");
  formats.setAttribute("aria-label", "動画の形式");
  for (const [value, label] of Object.entries(scheduleFormats)) {
    const button = publishingButton(label, () => {
      scheduleDesk.format = value;
      drawYoutubeSchedule(version);
      desk.querySelector('.schedule-formats [aria-pressed="true"]').focus({preventScroll:true});
    }, "quiet small");
    button.setAttribute("aria-pressed", String(scheduleDesk.format === value));
    formats.append(button);
  }
  filters.append(formats);
  const status = publishSelect(filters, "状態", "scheduleStatus", [
    [defaultScheduleFilter, "公開済みを除く"], ["all", "公開済みを含む"], ...Object.entries(scheduleStatuses),
  ], scheduleDesk.filter);
  status.onchange = () => {
    scheduleDesk.filter = status.value;
    drawYoutubeSchedule(version);
    desk.querySelector('[name="scheduleStatus"]').focus({preventScroll:true});
  };
  desk.append(filters);

  const tools = node("div", null, "schedule-tools");
  const plannerPanel = node("details", null, "panel schedule-tool");
  plannerPanel.open = local.plannerOpen ?? !compactSchedule.matches;
  const plannerSummary = node("summary", "一括で予定を組む");
  plannerSummary.onclick = () => { local.plannerOpen = !plannerPanel.open; };
  const planner = node("form", null, "schedule-planner panel-body");
  const prompt = publishField(planner, "指示", "schedulePrompt", node("textarea"));
  prompt.rows = 2;
  prompt.placeholder = "いい感じの案でスケジュールして";
  prompt.value = local.prompt;
  prompt.oninput = () => {local.prompt = prompt.value;};
  const settings = node("div", null, "schedule-toolbar");
  const model = publishField(settings, "予定案のモデル・推論の強さ", "scheduleModel", node("select"));
  const catalog = state.scheduleModels;
  const models = catalog?.items || [];
  for (const entry of models) {
    const choice = option(entry.id, entry.label + (entry.available ? "" : "（利用不可）"));
    choice.disabled = !entry.available;
    model.append(choice);
  }
  if (!catalog?.default) model.prepend(option("", catalog ? "利用できるモデルがありません" : "モデルを読み込み中"));
  model.value = models.some(entry => entry.id === scheduleModelChoice && entry.available)
    ? scheduleModelChoice : catalog?.default || "";
  model.disabled = !model.value || local.planning;
  model.onchange = () => {
    scheduleModelChoice = model.value;
    try { localStorage.setItem(scheduleModelKey, scheduleModelChoice); }
    catch {}
  };
  planner.append(settings);
  const planButtons = node("div", null, "schedule-toolbar");
  const examples = node("div", null, "inline");
  for (const [label, value] of [
    ["6時間おきの例", "未予約の長尺をテーマの初回公開が古い順に、明日18時から6時間おき。"],
    ["毎日2本の例", "未予約のショートを明日から毎日19:00に2本ずつ。"],
  ]) {
    examples.append(publishingButton(label, () => {
      local.prompt = prompt.value = value;
      prompt.focus();
    }, "quiet small"));
  }
  const reuse = publishingButton("前回の指示を戻す", () => reuseSchedulePrompt(local.history.items[0], lang, version), "quiet small");
  reuse.id = "youtube-schedule-reuse";
  examples.append(reuse);
  const plan = publishingButton(local.planning ? "予定案を作成中…" : "予定案を表示", async () => {
    local.planning = true;
    drawYoutubeSchedule(version);
    try {
      const reference = scheduleDesk.channels[lang === "ja" ? "en" : "ja"];
      const result = await api("/api/youtube/schedule/" + lang + "/plan", {prompt:local.prompt, format:scheduleDesk.format, model:model.value,
        drafts:scheduleDraftDates(local), referenceDrafts:scheduleDraftDates(reference)});
      for (const change of result.changes) {
        if (!local.pending[change.id]) local.changes[change.id] = change;
      }
      local.message = result.message;
      if (version === state.routeVersion && lang === scheduleDesk.lang && result.changes.length) {
        scheduleDesk.filter = defaultScheduleFilter;
        if (result.changes.some(change => items.some(item => item.id === change.id && item.format !== scheduleDesk.format))) {
          scheduleDesk.format = "all";
        }
      }
      saveScheduleDraft(lang);
    } finally {
      local.planning = false;
      if (version === state.routeVersion && lang === scheduleDesk.lang) {
        drawYoutubeSchedule(version);
      }
      loadYoutubeScheduleHistory(lang, state.routeVersion);
    }
  }, "primary small");
  plan.disabled = !model.value || local.planning || local.busy || Boolean(readError);
  planner.onsubmit = event => {event.preventDefault(); plan.click();};
  planButtons.append(examples, plan);
  planner.append(planButtons);
  plannerPanel.append(plannerSummary, planner);
  tools.append(plannerPanel);
  desk.append(tools);
  appendYoutubeScheduleHistory(tools, lang, version);
  if (local.message) {
    const message = node("p", local.message, "subtle");
    message.setAttribute("role", "status");
    desk.append(message);
  }

  const list = node("div", null, "schedule-list");
  list.setAttribute("role", "list");
  const planned = item => local.changes[item.id]?.publishAt || item.publishAt || "";
  const visible = items.filter(item => scheduleDesk.format === "all" || scheduleDesk.format === item.format)
    .filter(item => {
      const status = scheduleStatus(item);
      if (scheduleDesk.filter === defaultScheduleFilter) return status !== "public" && !isRecordedMissing(item);
      if (scheduleDesk.filter === "all") return !isRecordedMissing(item);
      return status === scheduleDesk.filter;
    });
  const chronological = item => planned(item) ? Date.parse(planned(item)) : Number.MAX_SAFE_INTEGER;
  visible.sort((a, b) => chronological(a) - chronological(b));
  const heading = node("div", null, "schedule-toolbar schedule-heading");
  const resultCount = node("span", visible.length + "件 ・ 日本時間（JST）", "subtle");
  resultCount.setAttribute("role", "status");
  heading.append(node("h2", "動画の公開状態"), resultCount);
  desk.append(heading, list);

  const footer = node("div", null, "schedule-toolbar schedule-footer");
  const count = node("span", null, "subtle");
  count.setAttribute("role", "status");
  const actions = node("div", null, "inline");
  const clear = publishingButton("予定案をクリア", () => {
    for (const change of availableScheduleChanges(local)) {
      delete local.changes[change.id];
      delete local.errors[change.id];
    }
    local.message = "";
    saveScheduleDraft(lang);
    drawYoutubeSchedule(version);
  }, "quiet small");
  const apply = publishingButton("YouTubeに反映", async () => {
    local.busy = true;
    const changes = availableScheduleChanges(local);
    drawYoutubeSchedule(version);
    try {
      const result = await api("/api/youtube/schedule/" + lang + "/apply", {channelId:channel.id, changes});
      for (const item of result.items) {
        if (item.queued) {
          local.pending[item.id] = changes.find(change => change.id === item.id);
          delete local.errors[item.id];
        } else local.errors[item.id] = item.error;
      }
      const queued = result.items.filter(item => item.queued).length;
      local.message = queued ? queued + "件の反映を受け付けました。" : "各動画の反映結果を確認してください。";
      saveScheduleDraft(lang);
      await loadYoutubeSchedule(lang, version);
    } finally {
      local.busy = false;
      if (version === state.routeVersion && lang === scheduleDesk.lang) drawYoutubeSchedule(version);
    }
  }, "primary small");
  actions.append(clear, apply);
  footer.append(count, actions);
  desk.append(footer);

  function updateFooter() {
    const drafts = availableScheduleChanges(local).length;
    const queued = Object.keys(local.pending).length;
    count.textContent = (drafts ? "未反映 " + drafts + "件" : "未反映なし") + (queued ? " ・ 反映中 " + queued + "件" : "");
    clear.disabled = !drafts || local.busy || local.planning;
    apply.disabled = !drafts || !channel?.manage || local.busy || local.planning || Boolean(readError);
  }
  const hints = [];
  function updateHints() {
    const counts = new Map();
    for (const item of items) {
      const timestamp = planned(item);
      if (timestamp) counts.set(timestamp, (counts.get(timestamp) || 0) + 1);
    }
    for (const [item, note] of hints) {
      const change = local.changes[item.id];
      const same = counts.get(planned(item)) || 0;
      const before = change && (scheduleWhen(change.expectedPublishAt) || "未予約");
      note.replaceChildren();
      if (before) note.append(node("small", "変更前 " + before.replace("T", " "), "subtle"));
      if (change?.reason) note.append(node("small", change.reason, "subtle"));
      if (same > 1) note.append(node("small", "同時刻に" + same + "本", "subtle"));
      if (item.observed && item.status === "missing" && item.recordedStatus !== "missing" && item.action !== "sync") {
        note.append(node("small", "制作室の投稿記録は未反映", "subtle"));
      }
      const error = local.errors[item.id] || item.error;
      if (error) note.append(node("small", error, "schedule-error"));
    }
  }
  for (const item of visible) {
    const line = node("div", null, "schedule-row");
    line.setAttribute("role", "listitem");
    const work = node("div", null, "schedule-work");
    const name = node("a", item.title, "text-link");
    name.href = caseHash(item.caseId) + "/" + item.runId + "/" + lang;
    work.append(name);
    const workInfo = [item.attempt && "試行 " + item.attempt, item.themeTitle].filter(Boolean).join(" ・ ");
    if (workInfo) work.append(node("small", workInfo, "subtle"));
    const scheduling = item.action === "schedule" || local.pending[item.id];
    const meta = node("div", null, "schedule-row-meta");
    meta.append(node("span", scheduleFormats[item.format], "schedule-format schedule-format--" + item.format),
      node("span", scheduling ? "反映中" : scheduleStatuses[scheduleStatus(item)], "schedule-status"));
    line.append(work, meta);
    if (item.videoId) {
      const actions = node("details", null, "schedule-row-actions");
      const summary = node("summary", "操作");
      summary.setAttribute("aria-label", "操作: " + item.title);
      actions.append(summary, externalLink("https://studio.youtube.com/video/" + item.videoId + "/edit", "YouTube Studio ↗"));
      if (item.channelId === channel?.id) {
        const sync = youtubeSyncButton(item, channel, () => loadYoutubeSchedule(lang, version), "制作室に状態を反映");
        sync.disabled ||= Boolean(scheduling || local.busy);
        actions.append(sync);
      }
      line.append(actions);
    }
    const time = node("div", null, "schedule-time");
    const change = local.changes[item.id];
    if (item.canSchedule || change) {
      const input = node("input");
      input.type = "datetime-local";
      input.value = scheduleWhen(planned(item));
      input.disabled = local.busy || local.planning || !item.canSchedule || Boolean(local.pending[item.id]);
      input.setAttribute("aria-label", item.title + "の公開予定日時");
      input.onchange = () => {
        if (local.busy || local.planning || input.validity.badInput) return;
        const when = input.value ? new Date(input.value + ":00+09:00") : null;
        if (when && (!Number.isFinite(when.getTime()) || when.getTime() <= Date.now())) {
          input.value = scheduleWhen(planned(item));
          notify("未来の日時を指定してください。", true);
          return;
        }
        delete local.errors[item.id];
        if (when && input.value !== scheduleWhen(item.publishAt)) {
          local.changes[item.id] = {id:item.id, videoId:item.videoId, publishAt:when.toISOString().replace(".000Z", "+00:00"),
            expectedPublishAt:item.publishAt};
        } else delete local.changes[item.id];
        input.value = scheduleWhen(planned(item));
        saveScheduleDraft(lang);
        updateHints();
        updateFooter();
      };
      time.append(input);
    } else if (item.publishAt) {
      time.append(node("span", scheduleWhen(item.publishAt).replace("T", " ")));
    }
    const note = node("div", null, "schedule-date-notes");
    time.append(note);
    hints.push([item,note]);
    line.append(time);
    list.append(line);
  }
  if (!visible.length) list.append(node("p", "該当する動画はありません。", "subtle"));
  updateHints();
  updateFooter();
}
