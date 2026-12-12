"use strict";

const $ = (id) => document.getElementById(id);
const languageName = { ja: "日本語", en: "English" };
const productionLanguage = { ja: "日本語", en: "英語", both: "日英" };
const effortName = { default: "モデル既定", low: "低", medium: "中", high: "高", xhigh: "XHigh", max: "Max", ultra: "Ultra" };
const modelForms = ["new", "rerun", "adapt", "short"];
const authorMode = "codex-film-v1";
const jobName = { queued: "待機中", running: "生成中", done: "完了", failed: "失敗", interrupted: "中断", needs_revision: "要改稿", needs_material: "資料待ち", script_ready: "台本確認" };
const pending = (run) => ["queued", "running"].includes(run.status);
const state = {
  models: [], authorModels: [], scheduleModels: null, cases: [], detail: null, lang: "ja", chosen: null, results: [],
  selected: { ja: "", en: "" }, sceneId: "", compare: false, compareKey: "",
  poll: null, routeVersion: 0, searchVersion: 0, resumeAfter: null, editTarget: null, reviewTarget: null,
  readingRequest: null, readingUrl: null, adaptTarget: null, awaitingEnglishFor: "",
  newVoice: null, shortVoice: null, voiceTrialView: false, voiceTrialSelected: "", voiceTrialBusy: false,
  chosenIdea: null, ideaLibrary: null, ideaRead: 0, rerunParent: null, listOrigin: "themes",
};

function node(tag, value, className) {
  const el = document.createElement(tag);
  if (value !== undefined && value !== null) el.textContent = String(value);
  if (className) el.className = className;
  return el;
}

function option(id, label) {
  const el = node("option", label);
  el.value = id;
  return el;
}

function safeUrl(value, localOnly = false) {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value, location.origin);
    if (!["http:", "https:"].includes(url.protocol) || (localOnly && url.origin !== location.origin)) return null;
    return url.href;
  } catch { return null; }
}

function externalLink(value, label) {
  const url = safeUrl(value);
  if (!url) return node("span", label);
  const a = node("a", label);
  a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
  return a;
}

async function api(path, data) {
  const options = { cache: "no-store", credentials: "same-origin" };
  if (data !== undefined) {
    options.method = "POST";
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(data);
  }
  const response = await fetch(path, options);
  const value = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(typeof value.error === "string" ? value.error : "通信に失敗しました（" + response.status + "）");
    error.status = response.status;
    if (typeof value.code === "string") error.code = value.code;
    throw error;
  }
  return value;
}

function notify(message = "", error = false, retry) {
  const box = $("notice");
  box.hidden = !message;
  box.classList.toggle("error", error);
  box.replaceChildren(node("span", message));
  if (retry) {
    const button = node("button", "再読み込み", "secondary small");
    button.type = "button"; button.onclick = retry;
    box.append(button);
  }
}

function detailPath(suffix = "") { return "/api/cases/" + encodeURIComponent(state.detail.id) + suffix; }
function caseHash(id) { return "#case/" + encodeURIComponent(id); }
function trim(value) { return String(value ?? "").trim(); }
function millis(value) {
  if (typeof value === "number") return value < 1e12 ? value * 1000 : value;
  return Date.parse(value || "") || 0;
}
function when(value) {
  const t = millis(value);
  return t ? new Intl.DateTimeFormat("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(t) : "";
}
function clock(value) {
  const seconds = Math.max(0, Math.floor(Number(value) || 0));
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

function productionNumber(data) {
  return data.ideaCaseCount > 1 ? "制作 " + data.ideaCaseNumber : "";
}

function renderNav() {
  const list = $("case-list");
  $("case-count").textContent = state.cases.filter((c) => !c.reference).length;
  const nodes = [];
  for (const sample of [false, true]) {
    const group = state.cases.filter((c) => Boolean(c.reference) === sample);
    if (!group.length) {
      if (!sample) nodes.push(node("p", "制作中の案件はまだありません。", "aside-empty"));
      continue;
    }
    if (sample) nodes.push(node("p", "品質の見本", "side-label"));
    for (const data of sample ? group : group.slice(0, 8)) {
      const a = node("a", null, "case-nav");
      a.href = caseHash(data.id);
      if (state.detail?.id === data.id && !$("case-view").hidden) a.setAttribute("aria-current", "page");
      a.append(node("strong", data.title || data.brief));
      const status = sample ? "日英の試作映像" : "日 " + (data.states?.ja || "—") + "　/　英 " + (data.states?.en || "—");
      a.append(node("small", [data.shortSourceTitle && "ショート", productionNumber(data), status].filter(Boolean).join("　·　")));
      nodes.push(a);
    }
  }
  list.replaceChildren(...nodes);
}

function modelLabel(run) {
  // Old runs stored a bare CLI slug; high was the studio's only setting then.
  const recorded = run.plan?.model;
  const [slug, suffix] = String(run.model || recorded?.requested || "").split("@");
  const titleCase = (family) => family[0].toUpperCase() + family.slice(1);
  const name = slug
    .replace(/^gpt-([0-9.]+)-(sol|astra)$/, (_, version, family) => "GPT-" + version + "-" + titleCase(family))
    .replace(/^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d{1,2}))?(?:-(\d{8}))?$/,
      (_, family, major, minor, release) => "Claude " + titleCase(family) + " " + major + (minor ? "." + minor : "") + (release ? " (" + release + ")" : ""));
  const effort = suffix || recorded?.effort || (slug.startsWith("gpt-") ? "high" : "");
  return [name || "記録なし", effortName[effort] || effort].filter(Boolean).join(" ／ ");
}
function modelCatalog(name) {
  return name === "short" || $(name + "-mode").value === authorMode ? state.authorModels : state.models;
}
function formProfiles(name) {
  return modelCatalog(name).filter((m) => m.modelId === $(name + "-model").value && m.available);
}
function selectedProfile(name) {
  return formProfiles(name).find((m) => (m.effort || "default") === $(name + "-effort").value);
}
function renderEfforts(name, wanted = $(name + "-effort").value) {
  const select = $(name + "-effort"), choices = formProfiles(name);
  const supported = new Set(choices.map((m) => m.effort || "default"));
  const levels = Object.keys(effortName).filter((level) => supported.has(level));
  for (const level of supported) if (!levels.includes(level)) levels.push(level);
  select.replaceChildren(...levels.map((level) => option(level, effortName[level] || level)));
  const defaultLevel = levels.includes("high") ? "high" : levels[0] || "";
  select.value = levels.includes(wanted) ? wanted : defaultLevel;
  select.disabled = !levels.length;
  const messages = modelCatalog(name).filter((m) => !m.available).map((m) => m.label + "　" + (m.reason || "利用できません"));
  if (choices[0]?.family !== "Claude" && choices[0]?.effort && !levels.includes("ultra")) {
    messages.push(choices[0].modelName + " のCLI対応一覧に Ultra はありません。");
  }
  const profile = selectedProfile(name);
  if (name === "new" && profile && !supportsIdeaModel(profile)) {
    messages.push("動画案の生成には別の対応モデルを選んでください。");
  }
  const note = $(name + "-model-note");
  note.textContent = messages.join(" ／ ");
  note.hidden = !note.textContent;
}
function renderModelForm(name, error = "") {
  const models = new Map();
  for (const m of modelCatalog(name)) {
    if (!models.has(m.modelId)) models.set(m.modelId, m);
  }
  const available = [...models.values()].filter((m) => m.available);
  const select = $(name + "-model"), previous = select.value;
  select.replaceChildren(...Array.from(models, ([id, m]) => {
    const opt = option(id, m.modelName + (m.available ? "" : "（利用不可）"));
    opt.disabled = !m.available;
    return opt;
  }));
  select.value = models.get(previous)?.available ? previous : available[0]?.modelId || "";
  select.disabled = !available.length;
  renderEfforts(name);
  if (error) {
    const note = $(name + "-model-note");
    note.textContent = error;
    note.hidden = false;
  }
}
function renderModels(error = "") {
  for (const name of modelForms) renderModelForm(name, error);
  refreshGenerationButtons();
}
function disableSubmitButtons(form, disabled) {
  for (const button of form.querySelectorAll('button[type="submit"]')) button.disabled = disabled || button.hidden;
}
function supportsIdeaModel(profile) {
  return state.models.some((m) => m.id === profile?.id && m.available);
}
function promptVersionEditor(editor, kind, label) {
  editor.append($("prompt-version-editor").content.cloneNode(true));
  editor.querySelector(".prompt-version-label").textContent = label + "の版";
  editor.querySelector(".prompt-text-label").textContent = label + "の本文";
  const path = "/api/" + kind + "-prompts";
  const select = editor.querySelector("select");
  const text = editor.querySelector("textarea");
  const save = editor.querySelector("button");
  const status = editor.querySelector('[role="status"]');
  save.textContent = label + "だけ保存";
  let items = [], busy = false;
  const selected = () => items.find((item) => String(item.version) === select.value);
  const changed = () => text.value.trim() !== selected()?.text;

  function sync() {
    select.disabled = busy || !items.length;
    text.disabled = select.disabled;
    save.disabled = text.disabled || !text.value.trim() || !changed();
  }
  function choose() {
    text.value = selected()?.text || "";
    status.textContent = "";
    sync();
  }
  function showVersions(data) {
    items = data.items;
    select.replaceChildren(...items.map((item) => option(item.version,
      "第" + item.version + "版 · " + (item.created ? when(item.created) : "標準"))));
    choose();
  }
  async function load() {
    if (busy) return;
    busy = true;
    sync();
    status.textContent = label + "を読み込み中…";
    try { showVersions(await api(path)); }
    catch (error) { status.textContent = error.message + " 開き直して再試行できます。"; }
    finally { busy = false; sync(); }
  }
  select.onchange = choose;
  text.oninput = () => {
    status.textContent = changed() ? "未保存の変更" : "";
    sync();
  };
  save.onclick = async () => {
    if (save.disabled) return;
    busy = true;
    sync();
    try {
      showVersions(await api(path, {text: text.value}));
      status.textContent = "第" + selected().version + "版を保存しました。";
    } catch (error) { status.textContent = error.message; }
    finally { busy = false; sync(); }
  };
  sync();
  return {
    load,
    hasSelection: () => Boolean(selected()),
    reset() { showVersions({items: []}); },
    version() {
      if (busy || !selected()) throw new Error("保存した" + label + "を選んでください。");
      if (changed()) throw new Error(label + "の変更を保存するか、保存済みの版を選んでください。");
      return selected().version;
    },
  };
}

function finishPromptControls(name) {
  const root = $(name + "-finish");
  root.append($("finish-options").content.cloneNode(true));
  const checkbox = root.querySelector("input");
  const panel = root.querySelector(".finish-editor");
  const editor = promptVersionEditor(panel, "finish", "仕上げ指示");
  checkbox.onchange = () => {
    panel.hidden = !checkbox.checked;
    if (checkbox.checked) editor.load();
  };
  return {
    syncMode() {
      root.hidden = (name !== "short" && $(name + "-mode").value !== authorMode)
        || (name === "rerun" && manualFinishRequested());
    },
    reset() { checkbox.checked = false; panel.hidden = true; },
    payload: () => root.hidden || !checkbox.checked ? {} : {finishPromptVersion: editor.version()},
  };
}
const finishForms = Object.fromEntries(modelForms.map((name) => [name, finishPromptControls(name)]));
const manualFinishEditor = promptVersionEditor($("rerun-manual-finish-prompt"), "finish", "仕上げ指示");

function manualFinishAvailable() {
  return Boolean(state.detail?.manualFinishAvailable && state.rerunParent?.reviseEdition);
}
function manualFinishRequested() {
  return manualFinishAvailable() && $("rerun-method").value === "finish";
}
$("rerun-method").onchange = () => {
  if (manualFinishRequested()) {
    finishForms.rerun.reset();
    manualFinishEditor.load();
  }
  syncRerunFields();
};

function shortPromptControls(name) {
  const panel = $(name + "-prompt-panel");
  const editor = promptVersionEditor(panel.querySelector(".prompt-editor"), "short", "ショートの制作指示");
  panel.ontoggle = () => { if (panel.open && !editor.hasSelection()) editor.load(); };
  return {
    reset() { panel.open = false; editor.reset(); },
    payload: () => panel.hidden || (!panel.open && !editor.hasSelection()) ? {} : {shortPromptVersion: editor.version()},
  };
}
const shortPrompts = {short: shortPromptControls("short"), rerun: shortPromptControls("rerun")};

function refreshGenerationButtons() {
  for (const form of Object.values(finishForms)) form.syncMode();
  for (const name of ["new", "rerun"]) {
    const form = $(name + "-form"), language = $(name + "-language").value;
    const origin = name === "new" ? (state.chosenIdea ? "この案で" : "テーマから") : "";
    form.querySelector('[value="video"]').textContent = name === "rerun" && manualFinishRequested()
      ? "仕上げ指示で作り直す" : origin + productionLanguage[language] + "の動画を生成";
    disableSubmitButtons(form, (name === "new" && !state.chosen && !state.chosenIdea) || !selectedProfile(name) || form.dataset.busy === "1");
    const ideas = form.querySelector('[value="ideas"]');
    if (ideas && !supportsIdeaModel(selectedProfile(name))) ideas.disabled = true;
  }
  drawVoiceSettings();
  const adapt = $("adapt-form");
  const short = $("short-form");
  disableSubmitButtons(short, !selectedProfile("short") || short.dataset.busy === "1");
  disableSubmitButtons(adapt, !state.adaptTarget || !selectedProfile("adapt") || adapt.dataset.busy === "1");
}

async function refreshCases() {
  const data = await api("/api/cases");
  state.cases = data.items || [];
  renderNav();
}
function view(id) {
  for (const name of ["loading", "new", "case", "ideas", "themes", "library", "publishing", "placements", "youtube-schedule", "x-posts"]) $(name + "-view").hidden = name !== id;
  for (const link of document.querySelectorAll(".library-link")) {
    if (link.getAttribute("href") === "#" + id) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  renderNav();
}
function closeList() {
  $("case-list").classList.remove("open");
  $("toggle-list").textContent = "一覧を開く"; $("toggle-list").setAttribute("aria-expanded", "false");
}
function closeEdit() {
  clearReadingPreview();
  state.editTarget = null;
  $("edit-form").hidden = true;
}
function closeReview() {
  state.reviewTarget = null;
  $("adopt-form").hidden = true;
}
function closeAdapt() {
  state.adaptTarget = null;
  $("adapt-form").hidden = true;
}
function clearPlayer(video) {
  if (!video.hasAttribute("src")) return;
  video.pause(); video.removeAttribute("src"); video.load();
}
function setPlayer(video, src) {
  const url = safeUrl(src, true);
  if (!url) { clearPlayer(video); return; }
  // A tiny media-fragment seek makes Edge paint the actual first frame before play.
  const firstFrame = new URL(url);
  firstFrame.hash = "t=0.001";
  if (video.getAttribute("src") !== firstFrame.href) { video.pause(); video.src = firstFrame.href; video.load(); }
}
function resetCase() {
  closeCut();
  $("author-commission").open = false;
  $("commission-select").dataset.signature = "";
  state.detail = null; state.selected = { ja: "", en: "" }; state.lang = "ja";
  state.awaitingEnglishFor = "";
  state.voiceTrialView = false; state.voiceTrialSelected = ""; state.voiceTrialBusy = false;
  state.newVoice = null; state.shortVoice = null;
  clearPlayer($("voice-trial-video"));
  $("voice-trial-style").value = "";
  state.sceneId = ""; state.compare = false; state.compareKey = ""; state.resumeAfter = null;
  for (const id of ["script-read-panel", "script-review-panel", "scene-panel", "brief-panel", "rerun-panel"]) $(id).open = false;
  $("history-panel").open = window.matchMedia("(min-width: 1160px)").matches;
  closeEdit(); closeReview(); closeAdapt(); closeYoutubeEdition(); closeLibraryPreview();
  if ($("voice-comparison").open) $("voice-comparison").close();
  for (const form of Object.values(finishForms)) form.reset();
  for (const form of Object.values(shortPrompts)) form.reset();
  setRerunParent(null);
  $("rerun-language").value = "ja";
  refreshGenerationButtons();
  clearPlayer($("player")); clearPlayer($("compare-player"));
}
async function route() {
  const version = ++state.routeVersion;
  closeThemeVideoBatch();
  clearTimeout(state.poll); notify(); closeList();
  state.chosenIdea = null;
  resetCase();
  const hash = location.hash;
  view("loading");
  try {
    if (hash === "#ideas" || hash.startsWith("#ideas/theme/")) {
      await openIdeaLibrary(hash, version);
      return;
    }
    if (hash === "#new" || hash.startsWith("#new/idea/")) {
      if (hash !== "#new") {
        const id = decodeURIComponent(hash.slice("#new/idea/".length));
        const library = await api("/api/ideas");
        if (version !== state.routeVersion) return;
        const idea = library.items.find((item) => item.id === id);
        if (!idea) throw new Error("指定した動画案が見つかりません。");
        if (idea.origin === "reference") { location.replace(caseHash(idea.caseId)); return; }
        state.chosenIdea = idea;
      }
      drawNewIdeaSelection();
      $("new-language").value = "ja"; refreshGenerationButtons();
      view("new"); document.title = "新しい案件 | Plunode 映像制作室";
      if (!state.chosenIdea && !state.results.length) searchThemes();
      return;
    }
    if (hash === "#x-posts" || hash.startsWith("#x-posts/theme/")) {
      await openXPosts(hash, version);
      return;
    }
    if (hash === "#youtube-schedule") {
      await openYoutubeSchedule(version);
      return;
    }
    if (hash === "#publishing" || hash === "#placements") {
      if (hash === "#publishing") await openYoutubeSettings(version);
      else await openPlacementDesk(version);
      return;
    }
    if (hash === "#themes" || !hash || hash === "#home") {
      await openThemeVideoList(version);
      return;
    }
    if (hash === "#library" || hash === "#trash") {
      await openProductionLibrary(hash === "#trash", version);
      return;
    }
    const [casePart, sourceRun, sourceLang] = hash.startsWith("#case/") ? hash.slice(6).split("/") : [];
    let id = casePart ? decodeURIComponent(casePart) : "";
    if (!id) {
      await refreshCases();
      if (version !== state.routeVersion) return;
      id = state.cases.find((c) => !c.reference)?.id || state.cases[0]?.id;
      if (!id) { location.replace("#new"); return; }
      history.replaceState(null, "", caseHash(id));
    }
    const data = await api("/api/cases/" + encodeURIComponent(id));
    if (version !== state.routeVersion) return;
    state.detail = data;
    const themeId = data.snapshot?.themeId || data.themeId;
    $("x-case-posts").hidden = !themeId;
    if (themeId) $("x-case-posts").href = "#x-posts/theme/" + encodeURIComponent(themeId);
    const latest = orderedRuns().find((run) => !run.finishSource);
    if (data.shortSource) state.lang = data.shortSource.language;
    if (latest?.plan?.japaneseMasterRunId && hasEdition(latest, "en")) {
      state.selected.ja = latest.plan.japaneseMasterRunId;
      state.selected.en = latest.id;
      state.lang = "en";
    }
    if (languageName[sourceLang] && data.runs.some((r) => r.id === sourceRun && r.editions?.[sourceLang]?.video)) {
      state.selected[sourceLang] = sourceRun;
      state.lang = sourceLang;
    }
    view("case"); drawCase(); schedule();
    if (!data.trashedAt && chosenRun()?.status === "script_ready") openDraft(chosenRun());
  } catch (err) {
    if (version !== state.routeVersion) return;
    $("loading-view").hidden = true; notify(err.message, true, route);
  }
}

function currentRuns() { return state.detail?.runs || []; }
function orderedRuns() {
  return [...currentRuns()].sort((a, b) => millis(b.created) - millis(a.created));
}
function playable(lang) { return orderedRuns().filter((r) => r.editions?.[lang]?.video); }
function hasEdition(run, lang) {
  return Boolean(run.editions?.[lang]?.video || (run.langs?.includes(lang)
    && (run.plan?.authorDraft?.[lang] || run.plan?.scenes?.some(s => s[lang]))));
}
function japaneseMaster(run) { return Boolean(run?.plan?.titles?.ja && !run.plan.titles.en); }
function sameSceneSequence(left, leftLang, right, rightLang) {
  if (leftLang === rightLang) return true;
  const [ja, en] = leftLang === "ja" ? [left, right] : [right, left];
  if (japaneseMaster(ja) || en?.plan?.japaneseMasterRunId) return Boolean(ja && en?.plan?.japaneseMasterRunId === ja.id);
  return true;
}
function runLanguage(run) {
  return productionLanguage[run.langs.length === 1 ? run.langs[0] : "both"];
}
function runNumber(runId) {
  return currentRuns().find((r) => r.id === runId)?.attempt ||
    orderedRuns().reverse().findIndex((r) => r.id === runId) + 1;
}
function chosenRun(lang = state.lang) {
  return currentRuns().find((r) => r.id === state.selected[lang] && hasEdition(r, lang));
}
function ensureSelection(lang) {
  if (chosenRun(lang)) return;
  const available = orderedRuns().filter((r) => hasEdition(r, lang));
  if (lang === "en" && state.awaitingEnglishFor) {
    const match = available.find((r) => r.plan?.japaneseMasterRunId === state.awaitingEnglishFor);
    if (match) { state.selected.en = match.id; state.awaitingEnglishFor = ""; }
    return;
  }
  state.selected[lang] = (available.find((r) => r.id === state.detail.accepted?.[lang])
    || available.find((r) => !r.finishSource) || available[0])?.id || "";
}
function finishLabel(run) {
  return run.finishSource || run.manualFinish ? " · 仕上げ稿" : run.finishPromptVersion ? " · 仕上げ前" : "";
}
function editionLabel(run, lang) {
  if (state.detail.reference) return "品質の見本";
  const trial = "試行 " + runNumber(run.id) + finishLabel(run) + (run.plan?.voiceTrial ? " · 音声差し替え" : "");
  if (!run.editions?.[lang]?.video) return trial + " · " + (jobName[run.status] || "台本");
  const adopted = state.detail.accepted?.[lang] === run.id || run.editions?.[lang]?.accepted;
  const needsWork = run.editions?.[lang]?.reviewStatus === "rework";
  return trial + (needsWork ? " · 要修正" : adopted ? " · 採用版" : run.finishPromptVersion ? "" : " · 試写版");
}
function drawCase() {
  const data = state.detail;
  $("case-channel").textContent = [data.shortSource ? "ショート" : data.reference ? "品質の見本" : "制作案件", productionNumber(data),
    "公開第" + data.revision + "版"].filter(Boolean).join("　/　");
  $("case-title").textContent = data.title || data.brief;
  $("case-brief").textContent = data.brief === data.title ? "" : data.brief || "";
  if (data.shortSource) {
    const link = node("a", "元の作品「" + data.shortSource.title + "」");
    link.href = caseHash(data.shortSource.caseId) + "/" + data.shortSource.runId + "/" + data.shortSource.language;
    $("case-brief").append(link);
  }
  syncRerunFields();
  $("case-view").classList.toggle("short-case", Boolean(data.shortSource));
  document.title = (data.title || "制作案件") + " | Plunode 映像制作室";
  const url = safeUrl(data.themeUrl);
  $("theme-link").hidden = !url;
  if (url) {
    $("theme-link").href = url;
    $("theme-link").title = data.themeTitle || data.title;
  }
  drawCaseOrganization(data);
  $("rerun-panel").hidden = Boolean(data.reference || data.trashedAt);
  $("reference-link").hidden = Boolean(data.reference);
  $("opening-study-link").hidden = !data.reference;
  for (const lang of Object.keys(languageName)) ensureSelection(lang);
  drawProgress(); drawWatch(); drawHistory();
}

function drawWatch() {
  const available = canTrialJapaneseVoice();
  if (!available || state.lang !== "ja") state.voiceTrialView = false;
  const trialView = state.voiceTrialView;
  $("voice-trial-tab").hidden = !available;
  $("voice-trial-tab").setAttribute("aria-pressed", String(trialView));
  $("ordinary-watch-screen").hidden = trialView;
  $("ordinary-watch-caption").hidden = trialView;
  $("case-publishing-actions").hidden = trialView;
  const lang = state.lang;
  const runs = orderedRuns().filter(r => trialView ? canTrialJapaneseVoice(r) : hasEdition(r, lang));
  const run = chosenRun();
  const ed = run?.editions[lang];
  for (const key of Object.keys(languageName)) {
    const tab = $("lang-" + key);
    tab.disabled = !currentRuns().some((r) => r.langs.includes(key));
    tab.setAttribute("aria-pressed", String(key === lang && !trialView));
  }
  const select = $("edition-select");
  const gap = lang === "en" && state.awaitingEnglishFor && !run;
  const versions = runs.map((r) => option(r.id, editionLabel(r, lang)));
  if (gap || !runs.length) versions.unshift(option("", gap ? "この日本語版に対応する英語版" : "制作中の版"));
  select.replaceChildren(...versions);
  select.disabled = !runs.length; select.value = run?.id || "";
  select.setAttribute("aria-label", trialView ? "元にする日本語版" : "試写する制作版");
  setPlayer($("player"), trialView ? null : ed?.video);
  drawVoiceTrials();
  $("player").closest(".screen").classList.toggle("script-preview", Boolean(gap) || run?.status === "script_ready");
  $("empty-video").hidden = Boolean(ed?.video);
  const draftMaterial = lang === "ja" && run?.storyboard ? "絵コンテと台本" : "台本";
  $("empty-video").textContent = run?.status === "script_ready" ? draftMaterial + "の確認後、" + runLanguage(run) + "の映像を生成できます。" : "映像の完成後、ここで試写できます。";
  const subtitle = safeUrl(ed?.subtitles, true);
  $("subtitle-link").hidden = !subtitle;
  $("voice-compare-edition").hidden = lang !== "ja" || !run;
  if (subtitle) $("subtitle-link").href = subtitle;
  $("preview-status").textContent = languageName[lang] + "　/　" + (run?.plan?.titles?.[lang] || state.detail.states?.[lang] || "待機中");
  if (lang === "ja" && (run?.japaneseVoice || run?.plan?.voiceTrial)) $("preview-status").textContent += "　·　" + japaneseVoiceLabel(run.japaneseVoice);
  const generation = generationTimeLabel(ed?.timing);
  if (generation) $("preview-status").textContent += "　·　" + generation;
  const selectedJapanese = chosenRun("ja");
  if (lang === "en" && run && selectedJapanese && !sameSceneSequence(selectedJapanese, "ja", run, "en")) {
    $("preview-status").textContent += "　·　日本語の試行 " + runNumber(selectedJapanese.id) + " とは別の制作版";
  }
  if (gap) {
    const source = "日本語の試行 " + runNumber(state.awaitingEnglishFor);
    $("empty-video").textContent = source + " から作った英語版はまだ試写できません。";
    $("preview-status").textContent = "English　/　" + source;
  }
  const tokens = tokenUsageDisplay(ed?.tokenUsage);
  if (tokens) $("preview-status").append("　·　", tokens);
  const approved = state.detail.accepted?.[lang] === run?.id || ed?.accepted;
  $("approval-row").hidden = trialView || !ed?.video || state.detail.reference || Boolean(state.detail.trashedAt);
  $("adapt-open").hidden = $("approval-row").hidden || lang !== "ja";
  $("revise-edition").hidden = $("approval-row").hidden || !state.detail.editionRevision;
  $("short-open").hidden = trialView || !ed?.video || Boolean(state.detail.shortSource || state.detail.trashedAt);
  const target = $("short-form").dataset;
  if ($("short-open").hidden || target.parent !== run?.id || target.language !== lang ||
      target.caseId !== state.detail.id) $("short-form").hidden = true;
  if ($("adapt-open").hidden || state.adaptTarget?.parent !== run?.id) closeAdapt();
  $("adopt-toggle").hidden = Boolean(approved);
  $("rework-toggle").hidden = ed?.reviewStatus === "rework";
  if ($("approval-row").hidden) closeReview();
  if (trialView) closeYoutubeEdition();
  drawPublishingActions(run, lang);
  drawScenes(run); drawEvidence(run); drawComparison();
}
function timings(run, lang) { return run?.editions?.[lang]?.timings || []; }
function seek(video, seconds) {
  if (!video.hasAttribute("src") || !Number.isFinite(Number(seconds))) return;
  const expected = video.src;
  const move = () => {
    if (video.src === expected) video.currentTime = Math.max(0, Number(seconds));
  };
  if (video.readyState >= 1) move();
  else video.addEventListener("loadedmetadata", move, { once: true });
}
function currentSceneFromPlayer() {
  const time = $("player").currentTime;
  const times = timings(chosenRun(), state.lang);
  return times.filter((t) => Number(t.start) <= time + 0.001).at(-1)?.id || times[0]?.id || state.sceneId;
}
function seekScene(id) {
  const time = timings(chosenRun(), state.lang).find((t) => t.id === id);
  if (time) seek($("player"), time.start);
}

function openDraft(run) {
  if (run.plan?.authorDraft?.[state.lang]) {
    $("script-read-panel").open = true;
    return $("script-read-panel");
  }
  const reviewed = state.lang === "ja" && (run.plan?.filmReview || run.plan?.editorialReview);
  const panel = state.lang === "ja" && run.storyboard ? $("script-review-panel") : $(reviewed ? "script-read-panel" : "scene-panel");
  panel.open = true;
  return panel;
}

function scriptItems(lines) {
  return lines.map((line) => {
    const item = node("li");
    if (line.heading) item.append(node("strong", line.heading));
    if (line.narration) item.append(node("p", line.narration));
    else if (line.silentSeconds != null) item.append(node("p", "語りなし（" + line.silentSeconds + "秒）", "subtle"));
    return item;
  });
}

function drawScriptReview(run) {
  const plan = run?.plan;
  const review = state.lang === "ja" && plan?.editorialReview;
  const visual = state.lang === "ja" && plan?.filmReview;
  const board = state.lang === "ja" && run?.storyboard;
  const frames = run?.editions?.[state.lang]?.contactSheet;
  const panel = $("script-review-panel"), body = $("script-review");
  const draftOpen = body.dataset.run === run?.id && body.querySelector("details")?.open;
  body.dataset.run = run?.id || "";
  panel.hidden = !(review || board || visual || frames);
  body.replaceChildren();
  if (board) {
    const link = node("a", undefined, "text-link");
    link.href = board; link.target = "_blank"; link.rel = "noopener";
    const sheet = node("img");
    sheet.src = board; sheet.alt = "各場面の原画を時間順に並べた絵コンテ"; sheet.loading = "lazy";
    sheet.style.width = "100%";
    link.append(sheet, document.createTextNode("絵コンテを拡大 ↗"));
    body.append(link);
  }
  if (frames) {
    const links = node("p");
    const link = node("a", "完成映像の抜き出しを見る ↗", "text-link");
    link.href = frames; link.target = "_blank"; link.rel = "noopener";
    links.append(link);
    body.append(links);
  }
  if (visual) {
    const notes = node("dl");
    if (plan.visualBeat && visual.focusVerdict) {
      const n = plan.scenes.findIndex((s) => s.id === plan.visualBeat.sceneId) + 1;
      notes.append(node("dt", "場面 " + n + " で見てほしいところ"), node("dd", plan.visualBeat.witness),
        node("dt", "実画を照合した結果"), node("dd", visual.focusVerdict.basis));
    }
    for (const row of visual.observations) notes.append(node("dt", row.sceneId + " の実画から見えたこと"), node("dd", row.seen));
    for (const row of visual.changes) notes.append(node("dt", row.sceneId + " の改稿理由"), node("dd", row.reason));
    body.append(notes);
  }
  if (!review) return;
  if (review.initialScript?.length) {
    const details = node("details"), text = node("ol");
    details.open = Boolean(draftOpen);
    text.append(...scriptItems(review.initialScript));
    details.append(node("summary", "初稿の語りを読む"), text);
    body.append(details);
  }
  const notes = node("dl");
  for (const [label, value] of [
    ["初稿で立てた問い", review.initialScope?.question],
    ["初稿の大筋", review.initialScope?.outline],
    ["初稿の台本と絵からAIが読み取ったこと", review.audience.retelling],
    ["初稿で伝わりにくかったこと", review.audience.unclear],
    ["改稿した理由", review.revisionReason],
    ["画面でたどれる発見", review.screenMoment?.discovery],
    ["その場面の描写", review.screenMoment?.pictureQuote],
    ["清書で軸にした問い", review.scope.question !== review.initialScope?.question && review.scope.question],
    ["清書に使った大筋", review.scope.outline !== review.initialScope?.outline && review.scope.outline],
  ]) {
    if (value) notes.append(node("dt", label), node("dd", value));
  }
  const checks = node("ul");
  for (const check of review.checks) {
    const beat = review.scope.beats.find((b) => b.id === check.beatId);
    const numbers = plan.scenes.map((s, i) => check.sceneIds.includes(s.id) ? i + 1 : null).filter(Boolean);
    const item = node("li");
    if (beat) item.append(node("strong", beat.meaning));
    if (numbers.length) item.append(node("span", "場面 " + numbers.join("・"), "subtle"));
    item.append(node("p", check.evidence));
    checks.append(item);
  }
  const rounds = review.rounds > 1 ? "（改稿" + review.rounds + "回）" : "";
  body.append(notes, node("h3", "清書した台本と企画の照合" + rounds), checks);
}

function drawScenes(run) {
  const scenes = (run?.plan?.scenes || []).filter(s => s[state.lang]);
  const lines = scenes.filter((scene) => scene[state.lang] && (scene[state.lang].narration || scene.asset === "authored"))
    .map((scene) => ({ ...scene[state.lang], silentSeconds: scene.silentSeconds }));
  const draft = run?.plan?.authorDraft?.[state.lang] || "";
  const editable = Boolean(draft && run.status === "script_ready");
  const showDraft = Boolean(draft && (!run.editions?.[state.lang]?.video || !lines.length));
  $("script-read-panel").hidden = !lines.length && !draft;
  $("script-read").hidden = showDraft;
  $("author-draft-form").hidden = !editable;
  $("author-text").hidden = !showDraft || editable;
  $("author-text").textContent = showDraft && !editable ? draft : "";
  const fromCaptions = run?.productionMode === "codex-film-v1";
  $("scene-panel").hidden = fromCaptions && !scenes.length;
  $("scene-panel-label").textContent = fromCaptions ? "字幕と再生位置" : "場面と台本";
  $("scene-select-label").textContent = fromCaptions ? "確認する字幕" : "確認する場面";
  const input = $("author-draft");
  const edition = editable ? run.id + "." + state.lang : "";
  if (input.dataset.edition !== edition) {
    input.dataset.edition = edition;
    input.value = editable ? draft : "";
  }
  $("script-read").replaceChildren(...scriptItems(lines));
  drawScriptReview(run);
  const intent = $("story-intent"), story = run?.plan?.story;
  intent.replaceChildren();
  for (const [key, label] of [["question", "初めて見る人の問い"], ["explanation", "この動画で伝えること"], ["visualCheck", "画面で確かめること"]]) {
    if (story?.[key]) intent.append(node("dt", label), node("dd", story[key]));
  }
  intent.hidden = !intent.childElementCount;
  $("scene-count").textContent = String(scenes.length);
  const select = $("scene-select");
  const ts = new Map(timings(run, state.lang).map((t) => [t.id, t.start]));
  select.replaceChildren(...scenes.map((s, i) => option(s.id, (ts.has(s.id) ? clock(ts.get(s.id)) + "　" : "") +
    (s[state.lang]?.heading || (fromCaptions && s[state.lang]?.narration) || "場面 " + (i + 1)))));
  if (!scenes.some((s) => s.id === state.sceneId)) state.sceneId = scenes[0]?.id || "";
  select.value = state.sceneId; select.disabled = !scenes.length;
  drawSceneText();
}
function drawSceneText() {
  const run = chosenRun();
  const scene = run?.plan?.scenes?.find((s) => s.id === state.sceneId);
  $("scene-narration").textContent = scene?.[state.lang]?.narration ||
    (scene?.asset === "authored" ? "語りを休む場面　" + scene.silentSeconds + " 秒" : "台本のある版を選ぶと、この場面の語りを確認できます。");
  const observations = scene?.[state.lang]?.reviewNotes || [];
  $("scene-notes").replaceChildren(...observations.map((o) => {
    const p = node("p", null, "review-note");
    p.append(node("strong", o.basis), document.createTextNode("　" + o.note));
    return p;
  }));
  const sources = (run?.plan?.sources || []).filter((s) => scene?.sourceIds?.includes(s.id));
  if (scene?.picture) $("scene-notes").prepend(node("p", scene.picture));
  $("scene-sources").replaceChildren(...sources.map((s) => externalLink(s.url, s.title || s.url)));
  const hasVideo = Boolean(run?.editions?.[state.lang]?.video);
  const silent = scene?.asset === "authored" && !scene[state.lang]?.narration;
  $("edit-toggle").hidden = state.detail.reference || !scene || run.productionMode === "codex-film-v1" ||
    (!hasVideo && run.status !== "script_ready") || (silent && state.lang !== "ja");
  $("edit-toggle").textContent = silent ? "無言で見せる時間を編集" : state.lang === "ja" ? "語り・読み方・間を編集" : "この場面の語りを編集";
  $("scene-from-playback").hidden = !scene || !hasVideo;
  if ($("edit-toggle").hidden) closeEdit();
}
function drawEvidence(run) {
  const plan = run?.plan || (!state.awaitingEnglishFor && orderedRuns().find((r) => r.plan)?.plan);
  const sources = plan?.sources || [];
  const links = node("div", null, "source-list");
  links.append(...sources.map((s) => externalLink(s.url, s.title || s.url)));
  const body = $("evidence");
  const themeLabel = state.detail.themeTitle ? state.detail.themeTitle + "　/　" : "";
  const nodes = [node("p", themeLabel + "テーマ公開第" + state.detail.revision + "版" + (state.detail.reference ? " · 試作の比較用保存版" : ""), "subtle")];
  if (run && !state.detail.reference) {
    const method = {"directed-film-v1": "演出・作画・試写に分けて制作", "codex-film-v1": "作者に一本を直接依頼"};
    nodes.push(node("p", "制作方式　" + (method[run.productionMode] || "既存の資料図版で制作"), "subtle"));
    if (plan?.japaneseMasterRunId) nodes.push(node("p", "英語版の元にした日本語版　試行 " + runNumber(plan.japaneseMasterRunId), "subtle"));
    nodes.push(node("p", "指定モデル・推論の強さ　" + modelLabel(run), "subtle"));
    if (run.plan?.model) nodes.push(node("p", "実行モデル　" + (run.plan.model.actual || "不明"), "subtle"));
    const ed = run.editions?.[state.lang];
    if (ed?.reviewReason) nodes.push(node("p", (ed.reviewStatus === "rework" ? "要修正　" : "採用理由　") + ed.reviewReason, "review-note"));
  }
  if (state.detail.reference) nodes.push(node("p", "脚本モデル・推論設定は未記録。英語話者による発音と抑揚の試聴は未実施です。", "subtle"));
  const sourceNote = plan?.sourceNotes?.[state.lang];
  if (sourceNote) nodes.push(node("p", sourceNote, "subtle"));
  if (sources.length) nodes.push(links);
  else if (!sourceNote) nodes.push(node("p", "生成した台本の出典はここに表示されます。", "subtle"));
  body.replaceChildren(...nodes);
  drawCommissions(run);
}

function drawCommissions(run) {
  const panel = $("author-commission"), select = $("commission-select");
  const entries = orderedRuns().flatMap(r => (r.authorCommissions || []).map(c => ({
    run: r.id, lang: c.lang, stage: c.stage, path: detailPath("/runs/" + r.id + "/commissions/" + c.lang + "/" + c.stage)
  })));
  panel.hidden = !entries.length;
  const signature = JSON.stringify([state.detail.id, run?.id, state.lang, entries.map(e => e.path)]);
  if (signature === select.dataset.signature) return;
  const sameEdition = select.dataset.edition === state.detail.id + "/" + run?.id + "/" + state.lang;
  const chosen = (sameEdition && entries.find(e => e.path === select.value))
    || entries.find(e => e.run === run?.id && e.lang === state.lang && e.stage === "film")
    || entries.find(e => e.run === run?.id && e.lang === state.lang) || entries[0];
  select.dataset.edition = state.detail.id + "/" + run?.id + "/" + state.lang;
  select.dataset.signature = signature;
  select.replaceChildren(...entries.map(e => option(e.path, "試行 " + runNumber(e.run) + "　" + languageName[e.lang] +
    "　" + (e.stage === "draft" ? "台本" : "映像制作"))));
  select.value = chosen?.path || "";
  if (panel.open && !panel.hidden) loadCommission();
}
async function loadCommission() {
  const panel = $("author-commission"), url = $("commission-select").value;
  if (!url || !panel.open || panel.hidden) return;
  const result = $("commission-body"), status = $("commission-status");
  result.replaceChildren();
  status.textContent = "依頼を読み込み中…";
  try {
    const record = await api(url);
    if ($("commission-select").value !== url) return;
    status.textContent = [record.model, effortName[record.effort] || record.effort].filter(Boolean).join(" ／ ");
    const requested = node("dl");
    for (const [key, label] of [["workingTitle", "選んだ案の仮題"], ["intendedDiscovery", "見終えたときの発見"],
      ["possibleOpening", "案に含まれる導入例"], ["possibleMaterials", "参考素材の提案"],
      ["suggestedSources", "案の参照資料"], ["operatorRequest", "運営者の依頼"]]) {
      if (record.request?.[key]) requested.append(node("dt", label), node("dd", record.request[key]));
    }
    const identity = record.identity ? [node("h3", "すべての作品に共通する前提"), node("pre", record.identity)] : [];
    result.replaceChildren(...identity, node("h3", "今回の依頼"), requested, node("h3", "制作依頼書"), node("pre", record.brief),
                           node("h3", "作者に送った指示"), node("pre", record.prompt));
  } catch (err) {
    if ($("commission-select").value === url) status.textContent = err.message;
  }
}
$("author-commission").ontoggle = loadCommission;
$("commission-select").onchange = loadCommission;

function compareCandidates() {
  const list = [];
  const current = chosenRun();
  for (const lang of [state.lang === "ja" ? "en" : "ja", state.lang]) {
    const candidates = playable(lang);
    if (lang !== state.lang) candidates.sort((a, b) => Number(sameSceneSequence(current, state.lang, b, lang))
      - Number(sameSceneSequence(current, state.lang, a, lang)));
    for (const run of candidates) {
      if (lang === state.lang && run.id === state.selected[lang]) continue;
      list.push({ key: JSON.stringify([run.id, lang]), lang, run });
    }
  }
  const sourceOfFinish = (run) => run?.manualFinish ? run.revisionBase : run?.finishSource;
  const paired = ({run, lang}) => lang === state.lang && (sourceOfFinish(run) === current?.id || sourceOfFinish(current) === run.id);
  return current ? list.sort((a, b) => Number(paired(b)) - Number(paired(a))) : list;
}
function drawComparison() {
  const choices = compareCandidates();
  const toggle = $("compare-toggle");
  toggle.hidden = state.voiceTrialView;
  toggle.disabled = !chosenRun()?.editions?.[state.lang]?.video || !choices.length;
  if (toggle.disabled) state.compare = false;
  toggle.setAttribute("aria-expanded", String(state.compare));
  toggle.textContent = state.compare ? "比較を閉じる" : "別の版と比較";
  $("watch-grid").classList.toggle("compare", state.compare);
  $("comparison").hidden = !state.compare;
  if (!state.compare) { clearPlayer($("compare-player")); return; }
  const selected = choices.find((c) => c.key === state.compareKey) || choices[0];
  state.compareKey = selected.key;
  const select = $("compare-select");
  select.replaceChildren(...choices.map((c) => option(c.key, languageName[c.lang] + "　" + editionLabel(c.run, c.lang))));
  select.value = selected.key;
  setPlayer($("compare-player"), selected.run.editions[selected.lang].video);
  const related = sameSceneSequence(chosenRun(), state.lang, selected.run, selected.lang);
  $("align-compare").disabled = !related || [chosenRun(), selected.run].some(r => r?.productionMode === "codex-film-v1");
  $("compare-label").textContent = (selected.run.plan?.titles?.[selected.lang] || languageName[selected.lang]) + (related ? "" : "　·　別の制作版");
}
function alignCompare() {
  if ($("align-compare").disabled) return;
  const key = currentSceneFromPlayer();
  const target = compareCandidates().find((c) => c.key === state.compareKey);
  const at = target && timings(target.run, target.lang).find((t) => t.id === key);
  if (at) seek($("compare-player"), at.start);
  else notify("比較する版に、この場面はありません。");
}
function switchPreview(lang, id) {
  const priorRun = chosenRun(), priorLang = state.lang;
  const anchor = currentSceneFromPlayer();
  state.lang = lang;
  state.awaitingEnglishFor = "";
  if (id) state.selected[lang] = id;
  else if (lang === "ja" && priorRun?.plan?.japaneseMasterRunId) state.selected.ja = priorRun.plan.japaneseMasterRunId;
  else if (lang === "en" && priorRun) {
    const previous = chosenRun("en");
    const derived = previous?.plan?.japaneseMasterRunId === priorRun.id ? previous
      : orderedRuns().find((r) => r.plan?.japaneseMasterRunId === priorRun.id && hasEdition(r, "en"));
    if (derived) state.selected.en = derived.id;
    else if (japaneseMaster(priorRun)) {
      state.selected.en = ""; state.awaitingEnglishFor = priorRun.id; state.resumeAfter = null;
    }
    else if (priorRun.status === "script_ready" && hasEdition(priorRun, "en")) state.selected.en = priorRun.id;
  }
  else if (priorRun?.status === "script_ready" && hasEdition(priorRun, lang)) state.selected[lang] = priorRun.id;
  ensureSelection(lang);
  const priorCues = [priorRun, chosenRun()].some(r => r?.productionMode === "codex-film-v1");
  const preserveTime = !priorCues && $("player").currentTime > 0.05 && sameSceneSequence(priorRun, priorLang, chosenRun(), lang);
  state.sceneId = preserveTime ? anchor : priorRun?.id === chosenRun()?.id ? state.sceneId : "";
  closeEdit(); closeReview(); closeAdapt();
  drawWatch(); drawProgress();
  if (chosenRun()?.status === "script_ready") openDraft(chosenRun());
  if (preserveTime && state.sceneId === anchor) seekScene(anchor);
}

function inspectScript(run) {
  const button = node("button", "この台本を確認", "quiet small");
  button.type = "button";
  button.onclick = () => {
    switchPreview(run.langs.includes(state.lang) ? state.lang : run.langs[0], run.id);
    openDraft(run).querySelector("summary").focus();
  };
  return button;
}
function statusButton(run) {
  if (state.detail.reference || !["running", "queued", "failed", "interrupted", "needs_revision", "needs_material", "script_ready"].includes(run.status)) return null;
  const startVideo = run.status === "script_ready";
  const resume = !pending(run);
  let label = resume ? "再開" : "中断";
  if (startVideo) label = "この台本で" + runLanguage(run) + "の映像を生成";
  if (run.status === "needs_revision") label = "改稿を再開";
  if (run.canAddMaterialLeads) label = "追加調査して再開";
  if (run.resumeWithSavedSources) label = "保存資料から再開";
  const button = node("button", label, "secondary small");
  button.type = "button";
  button.onclick = async () => {
    const draft = $("author-draft");
    if (startVideo && draft.dataset.edition === run.id + "." + state.lang &&
        draft.value !== run.plan?.authorDraft?.[state.lang]) {
      notify("台本に未保存の変更があります。変更した台本を保存すると、その版で制作できます。");
      draft.focus();
      return;
    }
    const edit = state.editTarget;
    if (startVideo && edit?.parent === run.id) {
      const scene = run.plan.scenes.find((scene) => scene.id === edit.sceneId);
      const line = scene[edit.lang];
      const readingChanged = edit.lang === "ja" && JSON.stringify(currentReadings()) !==
        JSON.stringify((line.readings || []).map(({ text, kana }) => ({ text, kana })));
      const timingChanged = edit.silent ? $("edit-silent").valueAsNumber !== scene.silentSeconds :
        edit.lang === "ja" && Object.entries(currentTiming()).some(
          ([key, value]) => value !== (scene.visualTiming?.[key] ?? (key === "beforeVoice" ? scene.leadSeconds : scene.tailSeconds) ?? null));
      if (trim($("edit-narration").value) !== line.narration || readingChanged || timingChanged || trim($("edit-reason").value)) {
        notify("編集中の変更があります。修正した台本を保存すると、その版から映像を生成できます。");
        $("edit-submit").focus();
        return;
      }
    }
    const active = state.detail.id;
    button.disabled = true;
    try {
      const payload = { runId: run.id };
      if (run.canAddMaterialLeads) {
        const leads = $("material-leads-" + run.id)?.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        if (leads?.length) payload.materialLeads = leads;
      }
      await api(detailPath(resume ? "/resume" : "/pause"), payload);
      if (state.detail?.id !== active) return;
      if (resume) state.resumeAfter = run.id;
      await reloadDetail();
      notify(startVideo ? "この台本から" + runLanguage(run) + "の映像生成を開始しました。" : resume ? "再開を受け付けました。" : "中断を受け付けました。処理の区切りで停止します。");
    } catch (err) { if (state.detail?.id === active) notify(err.message, true); }
    finally { button.disabled = false; }
  };
  return button;
}
function syncRerunFields() {
  const target = state.rerunParent, sourceShort = state.detail?.shortSource;
  $("rerun-prompt-panel").hidden = !sourceShort;
  $("rerun-method-field").hidden = !manualFinishAvailable();
  $("rerun-manual-finish-prompt").hidden = !manualFinishRequested();
  const mode = $("rerun-mode"), language = $("rerun-language");
  mode.disabled = Boolean(sourceShort || target?.reviseEdition);
  if (mode.disabled && mode.value !== authorMode) {
    mode.value = authorMode;
    renderModelForm("rerun");
  }
  const english = language.querySelector('option[value="en"]');
  const allowEnglish = target?.language === "en" || sourceShort?.language === "en";
  if (allowEnglish && !english) language.append(option("en", "英語を制作"));
  else if (!allowEnglish) english?.remove();
  if (target) language.value = target.language;
  else if (allowEnglish && !english) language.value = "en";
  language.disabled = Boolean(target);
  $("rerun-reason").placeholder = manualFinishRequested()
    ? "今回の仕上げで特に意識してほしい点"
    : target?.reviseEdition ? "例：冒頭の絵だけ変えて、語りとテンポは残す" : "空欄なら元の企画で生成します";
  refreshGenerationButtons();
}
function setRerunParent(run, language = "ja", reviseEdition = false) {
  state.rerunParent = run ? { runId: run.id, language, reviseEdition } : null;
  $("rerun-method").value = "revision";
  manualFinishEditor.reset();
  $("rerun-target").hidden = !run;
  $("rerun-target-label").textContent = run
    ? (reviseEdition ? productionLanguage[language] + "・元の映像" : "元の台本")
      + "　試行 " + runNumber(run.id) + "「" + run.plan.titles[language] + "」"
    : "";
  syncRerunFields();
}
function openRerunFrom(run, language, reviseEdition = false) {
  finishForms.rerun.reset();
  shortPrompts.rerun.reset();
  setRerunParent(run, language, reviseEdition);
  if (reviseEdition) {
    const model = modelCatalog("rerun").find((m) => m.available && m.id === run.model);
    if (model) {
      $("rerun-model").value = model.modelId;
      renderEfforts("rerun", model.effort || "default");
      refreshGenerationButtons();
    }
  }
  $("rerun-panel").open = true;
  $(manualFinishAvailable() ? "rerun-method" : "rerun-reason").focus();
}
$("rerun-target-clear").onclick = () => setRerunParent(null);
$("revise-edition").onclick = () => {
  const run = chosenRun();
  if (state.detail?.editionRevision && run?.editions?.[state.lang]?.video && !state.detail.trashedAt) {
    openRerunFrom(run, state.lang, true);
  }
};

function appendStopReport(parent, run) {
  const report = run.stopReport;
  const context = report.concept && report.concept !== report.theme
    ? "テーマ「" + report.theme + "」から、企画「" + report.concept + "」で制作。"
    : "制作テーマ　" + report.theme;
  parent.append(node("p", context, "stop-context"));
  const fields = node("dl", null, "stop-report");
  for (const [label, value] of [
    [run.status === "script_ready" ? "現在の状態" : "停止理由", report.reason],
    [run.status === "failed" && run.canAddMaterialLeads ? "保存された資料" : "視聴者への影響", report.impact],
    ["次にできること", report.next],
  ]) {
    if (value) fields.append(node("dt", label), node("dd", value));
  }
  parent.append(fields);
}

function historyLink(id, label) {
  const button = node("button", label, "quiet small");
  button.type = "button";
  button.onclick = () => {
    const details = $(id);
    for (let panel = details; panel; panel = panel.parentElement?.closest("details")) panel.open = true;
    details.querySelector("summary").focus();
    details.scrollIntoView({ block: "nearest" });
  };
  return button;
}

function closeCut() {
  state.openCut = null;
  clearPlayer($("cut-excerpt-video"));
  $("cut-excerpt-panel").hidden = true;
}
$("cut-excerpt-close").onclick = closeCut;

async function openCut(run) {
  closeCut();
  const target = {path: detailPath("/runs/" + encodeURIComponent(run.id) + "/cut")};
  state.openCut = target;
  const panel = $("cut-excerpt-panel"), status = $("cut-excerpt-status");
  const select = $("cut-scene"), play = $("cut-excerpt-play");
  $("cut-excerpt-title").textContent = "試行 " + runNumber(run.id) + " の保存稿";
  for (const id of ["cut-excerpt-controls", "cut-excerpt-screen", "cut-issue"]) $(id).hidden = true;
  status.textContent = "保存された試写稿と指摘を照合しています…";
  panel.hidden = false;
  panel.scrollIntoView({block: "nearest"});
  try {
    const cut = await api(target.path);
    if (state.openCut !== target) return;
    $("cut-excerpt-title").textContent += "　" + cut.title;
    select.replaceChildren(...cut.scenes.map((s, i) => option(s.id,
      "場面 " + (i + 1) + (s.heading ? "　" + s.heading : "") + (s.issue ? "（指摘あり）" : ""))));
    select.value = (cut.scenes.find(s => s.issue) || cut.scenes[0]).id;
    const showScene = () => {
      target.request = null;
      clearPlayer($("cut-excerpt-video")); $("cut-excerpt-screen").hidden = true;
      const scene = cut.scenes.find(s => s.id === select.value);
      $("cut-issue").textContent = scene.issue ? "試写時の指摘　" + scene.issue :
        cut.reviewed === false ? "この版はまだ試写審査を受けていません。" : "この場面への試写指摘はありません。";
      $("cut-issue").hidden = false;
      status.textContent = "";
      play.disabled = false;
    };
    select.onchange = showScene;
    showScene();
    $("cut-excerpt-controls").hidden = false;
    play.onclick = async () => {
      const request = {};
      target.request = request;
      const sceneId = select.value;
      play.disabled = true;
      status.textContent = "保存済みの原画・台詞・音から試写用の抜粋を準備しています…";
      try {
        const result = await api(target.path + "/excerpts", {cutId: cut.cutId, sceneId});
        if (state.openCut !== target || target.request !== request) return;
        setPlayer($("cut-excerpt-video"), result.video);
        $("cut-excerpt-screen").hidden = false;
        status.textContent = "再生ボタンで、この場面と前後のつながりを確認できます。";
      } catch (err) {
        if (state.openCut === target && target.request === request) status.textContent = err.message;
      } finally {
        if (state.openCut === target && target.request === request) play.disabled = false;
      }
    };
  } catch (err) {
    if (state.openCut === target) status.textContent = err.message;
  }
}

function previewAfterDiscard(run) {
  const runs = orderedRuns();
  const viewed = chosenRun();
  const lang = run.langs.includes(state.lang) ? state.lang : run.langs[0];
  const latest = runs.find((item) => item.editions?.[lang]?.video);
  if (viewed?.editions?.[state.lang]?.video && viewed.id !== run.id && latest?.id !== run.id) {
    return { run: viewed, lang: state.lang };
  }
  const remaining = runs.filter((item) => item.id !== run.id);
  for (const language of [lang, ...Object.keys(languageName).filter((item) => item !== lang)]) {
    const previous = remaining.find((item) => item.editions?.[language]?.video);
    if (previous) return { run: previous, lang: language };
  }
  return null;
}

function runActions(run, inHistory) {
  const actions = node("div", null, "run-actions");
  const scriptReady = run.status === "script_ready";
  if (run.cutAvailable) {
    const inspect = node("button", "保存稿の場面を試写", "secondary small");
    inspect.type = "button";
    inspect.onclick = () => openCut(run);
    actions.append(inspect);
  }
  if (scriptReady && (inHistory || run !== chosenRun())) actions.append(inspectScript(run));
  if (!scriptReady || inHistory || run === chosenRun()) {
    const button = statusButton(run);
    if (button) actions.append(button);
  }
  if (!inHistory && run.editorialAlternative) {
    actions.append(historyLink("alternative-" + run.id, "別案「" + run.editorialAlternative.title + "」を見る"));
  }
  const revisable = run.langs.filter((lang) => run.editions?.[lang]?.video);
  if (inHistory && state.detail.editionRevision && !state.detail.trashedAt) {
    for (const lang of revisable) {
      const label = revisable.length > 1 ? productionLanguage[lang] + "版から作り直す" : "この版から作り直す";
      const revise = node("button", label, "quiet small");
      revise.type = "button";
      revise.onclick = () => openRerunFrom(run, lang, true);
      actions.append(revise);
    }
    if (run.attempt > 1) {
      const discard = node("button", "この試行を削除", "quiet small");
      discard.type = "button";
      const reason = state.detail.discardBlockers?.[run.id];
      discard.disabled = Boolean(reason);
      if (reason) discard.title = reason;
      discard.onclick = async () => {
        const id = state.detail.id;
        if (!confirm("試行 " + run.attempt + "（" + runLanguage(run) + "）の履歴と、この試行の動画・編集素材を削除しますか？ 元に戻せません。")) return;
        discard.disabled = true;
        try {
          const result = await api(detailPath("/discard-run"), { runId: run.id });
          if (state.detail?.id !== id) return;
          const preview = previewAfterDiscard(run);
          const hash = caseHash(id) + (preview ? "/" + preview.run.id + "/" + preview.lang : "");
          history.replaceState(null, "", hash);
          await Promise.all([route(), refreshCases()]);
          if (state.detail?.id !== id) return;
          $("history-panel").open = true;
          const current = chosenRun();
          notify("試行 " + run.attempt + " を削除しました。" +
            (current?.editions?.[state.lang]?.video ? languageName[state.lang] + "の試行 " + runNumber(current.id) + " を表示しています。" : "") +
            (result.filesRemoved ? "" : "使用中のファイルは制作室の次回起動時に削除を再試行します。"));
        } catch (err) {
          if (state.detail?.id === id) notify(err.message, true);
        } finally { discard.disabled = false; }
      };
      actions.append(discard);
    }
  }
  if (!revisable.length && run.langs.includes("ja") && run.plan?.titles?.ja && run.stopReport && !scriptReady) {
    const reuse = node("button", "この台本をもとに新しい試行", "quiet small");
    reuse.type = "button";
    reuse.onclick = () => openRerunFrom(run, "ja");
    actions.append(reuse);
  } else if (!state.detail.editionRevision && run.status === "done" && run.langs.includes("ja") && run.plan?.titles?.ja) {
    const reuse = node("button", "この版をもとに新しい試行", "quiet small");
    reuse.type = "button";
    reuse.onclick = () => openRerunFrom(run, "ja");
    actions.append(reuse);
  }
  if (run.stopReport && !scriptReady) {
    if (["needs_material", "needs_revision", "failed"].includes(run.status)) {
      const free = node("button", "このテーマから自由に企画", "quiet small");
      free.type = "button";
      free.onclick = () => openFreeTheme(state.detail.themeId, state.detail.themeTitle, state.detail.revision);
      const ideas = node("a", "ほかの動画案を見る", "text-link");
      ideas.href = ideaLibraryHash(state.detail.themeId);
      actions.append(free, ideas);
    }
  }
  if (!inHistory && (run.materialResearch || run.canAddMaterialLeads)) {
    actions.append(historyLink("research-" + run.id, run.materialResearch ? "調査記録を見る" : "調査するURLを追加"));
  }
  if (!inHistory && ["failed", "needs_material"].includes(run.status) && run.stopReport && run.error && run.error !== run.stopReport.reason) {
    actions.append(historyLink("diagnostic-" + run.id, "停止時の記録を見る"));
  }
  return actions;
}

function drawProgress() {
  const ordered = orderedRuns(), latest = ordered[0];
  const selected = chosenRun();
  const relevant = ordered.filter((r) => pending(r)
    || (r === latest && ["interrupted", "failed", "needs_revision", "needs_material"].includes(r.status))
    || ((r === selected || r === latest) && r.status === "script_ready"));
  const boxes = relevant.map((run) => {
    const bad = run.status === "failed";
    const box = node("div", null, "status-box" + (bad ? " bad" : ""));
    box.append(node("strong", "試行 " + runNumber(run.id) + finishLabel(run) + " · " + (jobName[run.status] || run.status) + "　"));
    if (run.stopReport) appendStopReport(box, run);
    else box.append(node("span", run.error || briefProgress(run.progress)));
    box.append(runActions(run, false));
    return box;
  });
  $("run-progress").replaceChildren(...boxes);
}
function briefProgress(progress = "") {
  return (progress || "").replace(/^(資料を追加調査中（\d+回目）)　[\s\S]+$/, "$1");
}
function researchDetails(run) {
  const report = run.materialResearch || {};
  const rounds = report.rounds || [];
  const details = node("details", null, "material-research");
  details.id = "research-" + run.id;
  details.open = Boolean($(details.id)?.open);
  const label = run.materialResearch ? "追加調査の記録" : "追加調査";
  details.append(node("summary", label + (rounds.length ? "（" + rounds.length + "回）" : "")));
  if (report.error) details.append(node("p", report.error));
  for (const [i, round] of rounds.entries()) {
    const section = node("section");
    const status = round.status === "searching" ? (run.status === "running" ? "調査中" : "結果未保存")
      : round.status === "error" ? "調査エラー" : "";
    const inherited = round.inheritedFromRun ? "　試行 " + runNumber(round.inheritedFromRun) + " から引き継ぎ" : "";
    section.append(node("h4", "調査 " + (i + 1) + inherited + (status ? "　" + status : "")));
    if (round.need) section.append(node("p", round.need));
    if (round.sources?.length) {
      section.append(node("h5", "確認できた出典"));
      const list = node("ul");
      for (const source of round.sources) {
        const item = node("li");
        item.append(externalLink(source.url, source.title || source.url));
        if (source.locator) item.append(node("p", source.locator, "subtle"));
        if (source.excerpt) item.append(node("blockquote", source.excerpt));
        if (source.note) item.append(node("p", source.note));
        list.append(item);
      }
      section.append(list);
    } else if (round.status === "done") {
      section.append(node("p", "確認できた出典はありませんでした。"));
    }
    if (round.remaining) section.append(node("h5", "残った確認事項"), node("p", round.remaining));
    if (round.error) section.append(node("p", "調査エラー　" + round.error));
    details.append(section);
  }
  if (run.canAddMaterialLeads) {
    const input = node("textarea");
    input.id = "material-leads-" + run.id;
    input.rows = 2;
    input.inputMode = "url";
    input.spellcheck = false;
    input.value = $(input.id)?.value || "";
    const caption = node("label", "調べてほしい公開HTTPS URL（任意）");
    caption.htmlFor = input.id;
    const hint = node("p", run.resumeWithSavedSources ? "空欄のまま保存資料から再開できます。新しいURLも調べる場合は1行に1件、6件まで追加してください。" :
      "1行に1件、6件まで。再開すると本文を照合します。", "subtle");
    hint.id = input.id + "-hint";
    input.setAttribute("aria-describedby", hint.id);
    details.append(caption, hint, input);
  }
  return details;
}
function alternativeDetails(run) {
  const proposal = run.editorialAlternative;
  const details = node("details", null, "material-research");
  details.id = "alternative-" + run.id;
  details.open = Boolean($(details.id)?.open);
  details.append(node("summary", "別案　" + proposal.title), node("p", proposal.brief), node("p", proposal.reason, "subtle"));
  if (proposal.startedRunId) {
    details.append(node("p", "試行 " + runNumber(proposal.startedRunId) + " で選択済みです。"));
    return details;
  }
  const button = node("button", "この別案で新しい試行を開始", "secondary small");
  button.type = "button";
  button.onclick = async () => {
    const active = state.detail.id;
    button.disabled = true;
    try {
      const result = await api(detailPath("/alternative"), { runId: run.id, fingerprint: proposal.fingerprint });
      if (state.detail?.id !== active) return;
      state.resumeAfter = result.runId;
      await reloadDetail();
      notify("確認済みの出典を引き継いで、別案の試行を受け付けました。");
    } catch (err) { if (state.detail?.id === active) notify(err.message, true); }
    finally { button.disabled = false; }
  };
  details.append(node("p", "新しい試行には、これまでに確認した出典を引き継ぎます。", "subtle"), button);
  return details;
}
function drawHistory() {
  const ordered = orderedRuns();
  const active = document.activeElement;
  const editingLead = active?.id?.startsWith("material-leads-") && active;
  $("history-count").textContent = String(ordered.length);
  const rows = ordered.map((run) => {
    const row = node("div", null, "run-row");
    const heading = state.detail.reference ? "比較用の保存版" : "試行 " + runNumber(run.id);
    row.append(node("strong", heading + finishLabel(run) + "　" + (jobName[run.status] || run.status)));
    const langs = (run.langs || []).map((l) => languageName[l] || l).join(" / ");
    row.append(node("p", [when(run.created), langs, state.detail.reference ? null : modelLabel(run)].filter(Boolean).join("　·　"), "subtle"));
    const tokens = tokenUsageDisplay(run.tokenUsage, { scope: "試行全体" });
    if (tokens) {
      const tokenLine = node("p", null, "subtle");
      tokenLine.append(tokens);
      row.append(tokenLine);
    }
    if (run.shortPromptVersion) row.append(node("p", "ショートの制作指示 第" + run.shortPromptVersion + "版", "subtle"));
    if (run.finishPromptVersion) {
      const version = "仕上げ指示 第" + run.finishPromptVersion + "版";
      const source = run.finishSource && "仕上げ前の動画　試行 " + runNumber(run.finishSource);
      row.append(node("p", [version, source].filter(Boolean).join("　·　"), "subtle"));
    }
    if (run.revisionBase && !run.finishSource) row.append(node("p", "改稿の元の版　試行 " + runNumber(run.revisionBase), "subtle"));
    if (run.plan?.japaneseMasterRunId) row.append(node("p", "元の日本語版　試行 " + runNumber(run.plan.japaneseMasterRunId), "subtle"));
    if (run.chosenAlternative) row.append(node("p", "試行 " + runNumber(run.chosenAlternative.sourceRunId) + " の別案　" + run.chosenAlternative.title));
    if (run.reason) row.append(node("p", run.reason));
    if (run.stopReport) {
      const report = node("details", null, "history-report");
      report.id = "stop-report-" + run.id;
      report.open = Boolean($(report.id)?.open);
      report.append(node("summary", run.status === "script_ready" ? "台本の状態と次の操作" : "停止理由と次の操作"));
      appendStopReport(report, run);
      if (run.error && run.error !== run.stopReport.reason) {
        const diagnostic = node("details");
        diagnostic.id = "diagnostic-" + run.id;
        diagnostic.open = Boolean($(diagnostic.id)?.open);
        diagnostic.append(node("summary", "停止時の記録"), node("p", run.error));
        report.append(diagnostic);
      }
      row.append(report);
    } else if (run.error || (pending(run) && run.progress)) row.append(node("p", run.error || briefProgress(run.progress)));
    if (run.materialResearch || run.status === "needs_material") row.append(researchDetails(run));
    if (run.editorialAlternative) row.append(alternativeDetails(run));
    row.append(runActions(run, true));
    return row;
  });
  $("history").replaceChildren(...rows);
  if (editingLead) {
    const input = $(editingLead.id);
    input?.focus({ preventScroll: true });
    input?.setSelectionRange(editingLead.selectionStart, editingLead.selectionEnd);
  }
}
function schedule() {
  clearTimeout(state.poll);
  if (!currentRuns().some(pending) && !state.detail?.voiceTrials?.some(pending)) return;
  const id = state.detail.id;
  state.poll = setTimeout(async () => {
    if (state.detail?.id !== id) return;
    try { await reloadDetail(); }
    catch (err) {
      if (state.detail?.id === id) { notify(err.message, true, () => reloadDetail().catch((e) => notify(e.message, true))); schedule(); }
    }
  }, 2500);
}
async function reloadDetail() {
  if (!state.detail) return;
  const id = state.detail.id;
  const version = state.routeVersion;
  const previous = state.detail;
  const data = await api(detailPath());
  if (state.routeVersion !== version || state.detail?.id !== id) return;
  state.detail = data;
  const target = currentRuns().find((r) => r.id === state.resumeAfter);
  let switched = false;
  if (target && ["done", "script_ready"].includes(target.status)) {
    for (const lang of target.langs || []) {
      if (!hasEdition(target, lang) || lang === state.editTarget?.lang || lang === state.reviewTarget?.lang || (lang === "ja" && state.adaptTarget)) continue;
      state.selected[lang] = target.id;
    }
    if (target.langs.length === 1 && !state.editTarget && !state.reviewTarget && !state.adaptTarget) {
      state.lang = target.langs[0];
      if (target.plan?.japaneseMasterRunId) state.selected.ja = target.plan.japaneseMasterRunId;
      state.sceneId = ""; switched = true;
    }
    state.resumeAfter = null;
  }
  const outputs = (item) => JSON.stringify([item.accepted, (item.runs || []).map((r) =>
    [r.id, r.status, Boolean(r.plan), r.editions, r.authorCommissions])]);
  if (switched || previous.title !== data.title || outputs(previous) !== outputs(data)) {
    drawCase();
    const selected = chosenRun();
    if (selected?.status === "script_ready" && !previous.runs.some((r) => r.id === selected.id && r.status === "script_ready")) openDraft(selected);
  }
  else { drawProgress(); drawHistory(); drawVoiceSettings(); drawVoiceTrials(); }
  const summary = state.cases.find((c) => c.id === id);
  if (summary) { summary.states = data.states; summary.title = data.title; renderNav(); }
  schedule();
}

async function searchThemes() {
  const version = ++state.searchVersion;
  const q = $("theme-query").value.trim();
  $("search-status").textContent = "公開テーマを検索中…";
  $("theme-results").replaceChildren();
  try {
    const result = await api("/api/themes?q=" + encodeURIComponent(q));
    if (version !== state.searchVersion) return;
    state.results = result.items || [];
    $("search-status").textContent = state.results.length ? state.results.length + "件の候補から選択" : "一致する公開テーマがありません。別の言葉で検索できます。";
    drawThemeResults();
  } catch (err) {
    if (version === state.searchVersion) { state.results = []; $("search-status").textContent = err.message; }
  }
}
function selectTheme(item) {
  state.chosen = item;
  $("theme-selection").hidden = false;
  $("chosen-theme").textContent = item.title;
  $("theme-revision").value = item.revision;
  $("theme-revision").max = item.revision;
  $("theme-ideas-link").href = ideaLibraryHash(item.id);
  $("theme-ideas-link").hidden = false;
  drawThemeResults();
  refreshGenerationButtons();
}
function drawThemeResults() {
  const buttons = state.results.map((item) => {
    const button = node("button", null, "theme-result");
    button.type = "button";
    button.setAttribute("aria-pressed", String(state.chosen?.id === item.id));
    button.append(node("span", item.title), node("small", "第" + item.revision + "版"));
    button.onclick = () => selectTheme(item);
    return button;
  });
  $("theme-results").replaceChildren(...buttons);
}

// Preserve a request key across an ambiguous network failure or a page reload.
// An intentional new submission gets a new key after the server acknowledges it.
async function submitRun(scope, path, payload) {
  const key = "plunode.studio.request." + scope;
  const text = new TextEncoder().encode(JSON.stringify(payload));
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", text)), (n) => n.toString(16).padStart(2, "0")).join("");
  let prior;
  try { prior = JSON.parse(sessionStorage.getItem(key)); } catch { prior = null; }
  const requestId = prior?.hash === hash ? prior.requestId : crypto.randomUUID();
  sessionStorage.setItem(key, JSON.stringify({ hash, requestId }));
  const result = await api(path, { ...payload, requestId });
  sessionStorage.removeItem(key);
  return result;
}
function formAction(formId, handler) {
  const form = $(formId);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (form.dataset.busy === "1") return;
    const action = event.submitter?.value;
    const version = state.routeVersion;
    form.dataset.busy = "1"; disableSubmitButtons(form, true); notify();
    try { await handler(version, action); }
    catch (err) { if (state.routeVersion === version) notify(err.message, true); }
    finally {
      delete form.dataset.busy;
      if (["new-form", "rerun-form", "adapt-form", "short-form"].includes(formId)) refreshGenerationButtons();
      else disableSubmitButtons(form, false);
    }
  });
}

$("toggle-list").onclick = () => {
  const expanded = $("case-list").classList.toggle("open");
  $("toggle-list").setAttribute("aria-expanded", String(expanded));
  $("toggle-list").textContent = expanded ? "一覧を閉じる" : "一覧を開く";
};
$("search-themes").onclick = searchThemes;
$("ideas-theme").onchange = () => { location.hash = ideaLibraryHash($("ideas-theme").value); };
$("ideas-status").onchange = () => { if (state.ideaLibrary) drawIdeaLibrary(); };
$("theme-query").onkeydown = (e) => {
  if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); searchThemes(); }
};
for (const name of modelForms) {
  if (name !== "short") $(name + "-mode").onchange = () => { renderModelForm(name); refreshGenerationButtons(); };
  $(name + "-model").onchange = () => { renderEfforts(name); refreshGenerationButtons(); };
  $(name + "-effort").onchange = () => { renderEfforts(name); refreshGenerationButtons(); };
}
for (const id of ["new-language", "rerun-language"]) $(id).onchange = refreshGenerationButtons;
formAction("new-form", async (version, action) => {
  const profile = selectedProfile("new");
  const idea = state.chosenIdea;
  if ((!state.chosen && !idea) || !profile) return;
  const selection = idea ? { themeId: idea.themeId, revision: idea.revision, ideaId: idea.id, newIdeaCase: true }
    : { themeId: state.chosen.id, revision: Number($("theme-revision").value), brief: trim($("brief").value) };
  if (action === "ideas" && !idea) {
    if (!supportsIdeaModel(profile)) return;
    await submitRun("ideas", "/api/ideas/generate", { ...selection, model: profile.id });
    if (version !== state.routeVersion) return;
    $("ideas-status").value = "";
    location.hash = ideaLibraryHash(selection.themeId);
    return;
  }
  const result = await submitRun("new", "/api/cases", {
    ...selection, ...finishForms.new.payload(), model: profile.id, language: $("new-language").value,
    ...voicePayload($("new-language").value, state.newVoice),
    productionMode: $("new-mode").value, scriptFirst: action !== "video",
  });
  await refreshCases();
  if (state.routeVersion !== version) return;
  $("brief").value = "";
  finishForms.new.reset();
  location.hash = caseHash(result.id);
});
for (const lang of ["ja", "en"]) {
  $("lang-" + lang).onclick = () => {
    const fromTrial = state.voiceTrialView;
    state.voiceTrialView = false;
    if (state.lang !== lang) switchPreview(lang);
    else if (fromTrial) drawWatch();
  };
}
$("voice-trial-tab").onclick = () => {
  if (!canTrialJapaneseVoice()) return;
  state.voiceTrialView = true;
  state.compare = false;
  if (state.lang !== "ja") switchPreview("ja", chosenRun("ja").id);
  else drawWatch();
  loadTrialStyles();
};
$("edition-select").onchange = () => switchPreview(state.lang, $("edition-select").value);
$("compare-toggle").onclick = () => { state.compare = !state.compare; drawComparison(); if (state.compare) alignCompare(); };
$("compare-select").onchange = () => { state.compareKey = $("compare-select").value; drawComparison(); alignCompare(); };
$("align-compare").onclick = alignCompare;
$("scene-select").onchange = () => {
  state.sceneId = $("scene-select").value; closeEdit();
  $("player").pause();
  drawSceneText(); seekScene(state.sceneId);
  if (state.compare && !$("align-compare").disabled) {
    const target = compareCandidates().find((c) => c.key === state.compareKey);
    const t = target && timings(target.run, target.lang).find((item) => item.id === state.sceneId);
    if (t) seek($("compare-player"), t.start);
  }
};
$("scene-from-playback").onclick = () => {
  const id = currentSceneFromPlayer();
  if (!id || state.sceneId === id) return;
  closeEdit();
  state.sceneId = id; $("scene-select").value = id; drawSceneText();
};
// Keep one soundtrack audible when a reviewer swaps between previews.
const players = [$("player"), $("compare-player"), $("reading-player")];
for (const player of players) {
  player.addEventListener("play", () => { for (const other of players) if (other !== player) other.pause(); });
}
function openReview(action) {
  const run = chosenRun();
  if (!run?.editions?.[state.lang]?.video) return;
  const isRework = action === "rework";
  state.reviewTarget = Object.freeze({ caseId: state.detail.id, runId: run.id, lang: state.lang, action });
  $("review-target").textContent = languageName[state.lang] + "　/　" + editionLabel(run, state.lang);
  $("review-reason-label").textContent = isRework ? "修正が必要な理由" : "採用理由";
  $("review-submit").textContent = isRework ? "要修正として記録" : "採用を記録";
  $("adopt-form").hidden = false; $("adopt-reason").value = ""; $("adopt-reason").focus();
}
$("adopt-toggle").onclick = () => openReview("adopt");
$("rework-toggle").onclick = () => openReview("rework");
$("adopt-cancel").onclick = closeReview;
formAction("adopt-form", async (version) => {
  const target = state.reviewTarget;
  if (!target || target.caseId !== state.detail?.id) return;
  await api(detailPath("/" + target.action), { lang: target.lang, runId: target.runId, reason: trim($("adopt-reason").value) });
  if (version !== state.routeVersion) return;
  if (state.reviewTarget === target) closeReview();
  await reloadDetail(); notify(target.action === "rework" ? "この版を要修正として記録しました。" : "この言語の採用版を記録しました。");
});
function clearReadingPreview() {
  state.readingRequest?.abort();
  state.readingRequest = null;
  const player = $("reading-player");
  clearPlayer(player);
  if (state.readingUrl) URL.revokeObjectURL(state.readingUrl);
  state.readingUrl = null;
  player.hidden = true;
  $("listen-reading").disabled = false;
  $("reading-status").textContent = "";
}
function addReading(term = "", kana = "") {
  const row = node("div", null, "reading-row");
  for (const [name, text] of [["字幕の表記", term], ["読み（かな）", kana]]) {
    const label = node("label", name), field = node("input");
    field.type = "text"; field.value = text; field.required = true;
    field.addEventListener("input", clearReadingPreview);
    label.append(field); row.append(label);
  }
  const remove = node("button", "削除", "quiet small");
  remove.type = "button";
  remove.onclick = () => { clearReadingPreview(); row.remove(); $("add-reading").focus(); };
  row.append(remove); $("reading-rows").append(row);
  return row;
}
function currentReadings() {
  return Array.from($("reading-rows").children, (row) => {
    const [term, kana] = row.querySelectorAll("input");
    return { text: trim(term.value), kana: trim(kana.value) };
  });
}
$("add-reading").onclick = () => {
  clearReadingPreview();
  addReading().querySelector("input").focus();
};
$("edit-narration").addEventListener("input", clearReadingPreview);
$("listen-reading").onclick = async () => {
  const target = state.editTarget;
  if (target?.lang !== "ja") return;
  clearReadingPreview();
  const request = new AbortController();
  state.readingRequest = request;
  const current = () => state.readingRequest === request && state.editTarget === target;
  const status = $("reading-status"), player = $("reading-player");
  $("listen-reading").disabled = true; status.textContent = "音声を生成中…";
  try {
    const audio = await readingAudio({ narration: trim($("edit-narration").value), readings: currentReadings() }, request.signal);
    if (!current()) return;
    state.readingUrl = URL.createObjectURL(audio);
    player.src = state.readingUrl; player.hidden = false;
    status.textContent = "試聴用の音声";
    try { await player.play(); }
    catch { if (current()) status.textContent = "再生ボタンで試聴できます。"; }
  } catch (err) {
    if (current()) status.textContent = err.message;
  } finally {
    if (current()) {
      state.readingRequest = null; $("listen-reading").disabled = false;
    }
  }
};
async function readingAudio(payload, signal) {
  const response = await fetch("/api/reading-preview", {
    method: "POST", credentials: "same-origin", cache: "no-store", signal,
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const value = await response.json().catch(() => ({}));
    throw new Error(value.error || "試聴用の音声を生成できませんでした。");
  }
  return response.blob();
}

const defaultJapaneseVoice = "VOICEVOX 青山龍星";
function japaneseVoiceLabel(profile) {
  return profile ? "AivisSpeech " + profile.label : defaultJapaneseVoice;
}
function voicePayload(language, profile) {
  return language !== "en" && profile ? { japaneseVoiceStyleId: profile.styleId } : {};
}
function drawVoiceSettings() {
  $("new-voice-open").hidden = $("new-language").value === "en";
  $("new-voice-open").textContent = "日本語音声　" + japaneseVoiceLabel(state.newVoice);
  $("short-voice-open").hidden = $("short-form").dataset.language === "en";
  $("short-voice-open").textContent = "日本語音声　" + japaneseVoiceLabel(state.shortVoice);
  const data = state.detail;
  $("case-voice-open").hidden = !data || data.reference || Boolean(data.trashedAt) || !("japaneseVoice" in data);
  $("case-voice-open").textContent = "次の日本語生成の音声　" + japaneseVoiceLabel(data?.japaneseVoice);
}
function canTrialJapaneseVoice(run = chosenRun("ja")) {
  const ed = run?.editions?.ja;
  return Array.isArray(state.detail?.voiceTrials) && !state.detail.reference && !state.detail.trashedAt
    && Boolean(ed?.video && ed?.subtitles);
}
function drawVoiceTrials() {
  $("voice-trial-panel").hidden = !state.voiceTrialView;
  const player = $("voice-trial-video");
  if (!state.voiceTrialView) { clearPlayer(player); return; }
  const source = chosenRun("ja");
  const trials = (state.detail.voiceTrials || []).filter(t => t.sourceRunId === source?.id);
  const trial = trials.find(t => t.id === state.voiceTrialSelected) || trials[0];
  state.voiceTrialSelected = trial?.id || "";
  const select = $("voice-trial-select");
  select.replaceChildren(...trials.map(t => option(t.id,
    japaneseVoiceLabel(t.japaneseVoice) + " · " + (t.promoted ? "採用済み" : jobName[t.status]))));
  select.value = state.voiceTrialSelected;
  $("voice-trial-versions").hidden = !trials.length;
  const status = [trial?.progress, trial?.error,
    trial?.fittedCues ? "字幕の時間に合わせ、" + trial.fittedCues + "区間の話速を調整" : ""];
  $("voice-trial-status").textContent = status.filter(Boolean).join("　·　");
  $("voice-trial-screen").hidden = !trial?.video;
  setPlayer(player, trial?.video);
  $("voice-trial-adopt").hidden = !trial?.video || Boolean(trial.promoted);
  $("voice-trial-adopt").disabled = state.voiceTrialBusy;
  $("voice-trial-create").disabled = state.voiceTrialBusy || !canTrialJapaneseVoice();
}
async function loadTrialStyles() {
  const version = state.routeVersion;
  const status = $("voice-trial-connection"), select = $("voice-trial-style");
  status.textContent = "AivisSpeechに接続中…";
  try {
    const {items} = await api("/api/reading-preview/aivis-styles");
    if (version !== state.routeVersion) return;
    const saved = select.value;
    select.replaceChildren(option("", defaultJapaneseVoice), ...items.map(style => option(style.id, style.label)));
    if ([...select.options].some(item => item.value === saved)) select.value = saved;
    status.textContent = "";
  } catch (error) {
    if (version !== state.routeVersion) return;
    select.replaceChildren(option("", defaultJapaneseVoice));
    status.textContent = error.message + " VOICEVOXは選べます。";
  }
}
$("voice-trial-select").onchange = () => {
  state.voiceTrialSelected = $("voice-trial-select").value;
  drawVoiceTrials();
};
async function runVoiceTrialAction(suffix, payload, onResult) {
  const version = state.routeVersion;
  if (state.voiceTrialBusy) return;
  state.voiceTrialBusy = true;
  drawVoiceTrials();
  try {
    const result = await api(detailPath("/voice-trials" + suffix), payload);
    if (version !== state.routeVersion) return;
    onResult(result);
    await reloadDetail();
  } catch (error) {
    if (version === state.routeVersion) notify(error.message, true);
  } finally {
    if (version === state.routeVersion) {
      state.voiceTrialBusy = false;
      drawVoiceTrials();
    }
  }
}
$("voice-trial-create").onclick = () => {
  if (!canTrialJapaneseVoice()) return;
  const style = $("voice-trial-style").value;
  runVoiceTrialAction("", {runId: chosenRun("ja").id, styleId: style === "" ? null : Number(style)},
    result => { state.voiceTrialSelected = result.id; });
};
$("voice-trial-adopt").onclick = () => {
  const trialId = state.voiceTrialSelected;
  if (!trialId) return;
  runVoiceTrialAction("/adopt", {trialId}, result => {
    state.voiceTrialView = false;
    state.lang = "ja";
    state.selected.ja = result.runId;
    notify("音声候補の動画を日本語版に採用しました。");
  });
};

const voiceComparison = {
  request: null, connection: 0, readings: [], target: null, items: [], canAssignAivis: false, saving: false,
  tracks: ["voicevox", "aivis"].map(provider => ({
    provider, player: $("voice-player-" + provider), status: $("voice-status-" + provider), url: null,
  })),
};
function clearVoiceComparison() {
  voiceComparison.request?.abort();
  voiceComparison.request = null;
  $("voice-compare-generate").disabled = false;
  for (const track of voiceComparison.tracks) {
    clearPlayer(track.player);
    track.player.hidden = true;
    if (track.url) URL.revokeObjectURL(track.url);
    track.url = null;
    track.status.textContent = "";
  }
}
function comparisonReadings() {
  const text = trim($("voice-compare-text").value).replace(/\s+/g, " ");
  return voiceComparison.readings.filter(rule => rule.text && text.includes(rule.text.replace(/\s+/g, " ")));
}
function updateComparisonReadings() {
  const count = comparisonReadings().length;
  $("voice-compare-readings").hidden = !count;
  $("voice-compare-readings").textContent = "この文に読み指定 " + count + " 件を適用";
}
async function connectAivis() {
  const connection = ++voiceComparison.connection;
  const current = () => $("voice-comparison").open && voiceComparison.connection === connection;
  const select = $("voice-aivis-style"), status = $("voice-aivis-connection");
  const previous = voiceComparison.target?.profile?.styleId ?? select.value;
  voiceComparison.canAssignAivis = false;
  refreshVoiceAssignment();
  select.disabled = true;
  $("voice-aivis-reload").disabled = true;
  status.textContent = "AivisSpeechに接続中…";
  try {
    const {items, canSetJapaneseVoice} = await api("/api/reading-preview/aivis-styles");
    if (!current()) return;
    voiceComparison.items = items;
    voiceComparison.canAssignAivis = Boolean(canSetJapaneseVoice);
    select.replaceChildren(...items.map(style => option(style.id, style.label)));
    if (items.some(style => String(style.id) === String(previous))) select.value = previous;
    select.disabled = false;
    status.textContent = "";
  } catch (error) {
    if (!current()) return;
    select.replaceChildren();
    status.textContent = error.status === 404 ? "制作室を更新するとAivisSpeechに接続できます。" : error.message;
  } finally {
    if (current()) {
      $("voice-aivis-reload").disabled = false;
      refreshVoiceAssignment();
    }
  }
}
function openVoiceComparison(line, target = null) {
  clearVoiceComparison();
  voiceComparison.target = target;
  voiceComparison.saving = false;
  voiceComparison.canAssignAivis = false;
  refreshVoiceAssignment();
  $("voice-assign-status").textContent = "";
  voiceComparison.readings = line?.readings || [];
  $("voice-compare-text").value = (line?.narration ||
    "ルート66は、もともと「ルート60」になる予定だった。1926年の春、州の道路当局者が代わりに「66」を提案した。").slice(0, 800);
  updateComparisonReadings();
  $("player").pause();
  $("voice-trial-video").pause();
  $("compare-player").pause();
  $("reading-player").pause();
  $("voice-comparison").showModal();
  connectAivis();
}
$("voice-compare-open").onclick = () => openVoiceComparison();
function caseVoiceLine() {
  const run = chosenRun("ja");
  const scenes = run?.plan?.scenes || [];
  const scene = scenes.find(s => s.id === state.sceneId)?.ja || scenes.find(s => s.ja?.narration)?.ja;
  const draft = $("author-draft");
  const selected = draft.value.slice(draft.selectionStart, draft.selectionEnd);
  return scene || {narration: selected || run?.plan?.authorDraft?.ja};
}
function refreshVoiceAssignment() {
  const target = voiceComparison.target;
  for (const provider of ["voicevox", "aivis"]) {
    const button = $("voice-assign-" + provider);
    button.hidden = !target;
    button.disabled = voiceComparison.saving || (provider === "aivis" &&
      (!voiceComparison.canAssignAivis || !voiceComparison.items.length));
  }
}
async function saveComparedVoice(provider) {
  const target = voiceComparison.target;
  if (!target || voiceComparison.saving) return;
  const style = provider === "aivis"
    ? voiceComparison.items.find(item => String(item.id) === $("voice-aivis-style").value) : null;
  if (provider === "aivis" && (!style || !voiceComparison.canAssignAivis)) return;
  const profile = style ? {styleId: style.id, label: style.label} : null;
  const status = $("voice-assign-status");
  if (target.field) {
    state[target.field] = profile;
    target.profile = profile;
    drawVoiceSettings();
    status.textContent = "このフォームの日本語音声を設定しました。";
    return;
  }
  if (state.detail?.id !== target.caseId) return;
  const version = state.routeVersion;
  voiceComparison.saving = true;
  refreshVoiceAssignment();
  try {
    const result = await api(detailPath("/japanese-voice"), {styleId: profile?.styleId ?? null});
    if (version !== state.routeVersion) return;
    state.detail.japaneseVoice = result.japaneseVoice;
    target.profile = result.japaneseVoice;
    drawVoiceSettings();
    if (voiceComparison.target === target) status.textContent = "次の日本語生成に使う音声を保存しました。";
  } catch (error) {
    if (voiceComparison.target === target) status.textContent = error.message;
  } finally {
    if (voiceComparison.target === target) {
      voiceComparison.saving = false;
      refreshVoiceAssignment();
    }
  }
}
$("voice-compare-edition").onclick = () => openVoiceComparison(caseVoiceLine());
$("case-voice-open").onclick = () => openVoiceComparison(caseVoiceLine(), {
  caseId: state.detail.id, profile: state.detail.japaneseVoice,
});
$("new-voice-open").onclick = () => openVoiceComparison(null, {field: "newVoice", profile: state.newVoice});
$("short-voice-open").onclick = () => openVoiceComparison(caseVoiceLine(), {field: "shortVoice", profile: state.shortVoice});
for (const provider of ["voicevox", "aivis"]) {
  $("voice-assign-" + provider).onclick = () => saveComparedVoice(provider);
}
$("voice-compare-scene").onclick = () => openVoiceComparison({
  narration: trim($("edit-narration").value), readings: currentReadings(),
});
$("voice-compare-close").onclick = () => $("voice-comparison").close();
$("voice-comparison").onclose = () => {
  voiceComparison.connection++;
  voiceComparison.target = null;
  clearVoiceComparison();
};
$("voice-aivis-reload").onclick = () => {
  clearVoiceComparison();
  connectAivis();
};
$("voice-compare-text").oninput = () => {
  clearVoiceComparison();
  updateComparisonReadings();
};
$("voice-aivis-style").onchange = clearVoiceComparison;
for (const track of voiceComparison.tracks) {
  track.player.onplay = () => {
    for (const other of voiceComparison.tracks) if (track !== other) other.player.pause();
  };
}
$("voice-compare-form").onsubmit = async event => {
  event.preventDefault();
  const narration = trim($("voice-compare-text").value);
  if (!narration) return;
  clearVoiceComparison();
  const request = new AbortController();
  voiceComparison.request = request;
  $("voice-compare-generate").disabled = true;
  const readings = comparisonReadings();
  const style = $("voice-aivis-style");
  const current = () => voiceComparison.request === request && $("voice-comparison").open;
  await Promise.all(voiceComparison.tracks.map(async track => {
    if (track.provider === "aivis" && (style.disabled || style.value === "")) return;
    track.status.textContent = "音声を生成中…";
    try {
      const audio = await readingAudio({narration, readings, provider: track.provider,
        ...(track.provider === "aivis" ? {styleId: Number(style.value)} : {})}, request.signal);
      if (!current()) return;
      track.url = URL.createObjectURL(audio);
      track.player.src = track.url;
      track.player.hidden = false;
      track.status.textContent = "";
    } catch (error) {
      if (current()) track.status.textContent = error.message;
    }
  }));
  if (current()) {
    voiceComparison.request = null;
    $("voice-compare-generate").disabled = false;
  }
};

function currentTiming() {
  const seconds = (input) => input.value === "" && !input.validity.badInput ? null : input.valueAsNumber;
  return { beforeVoice: seconds($("edit-before-voice")), afterVoice: seconds($("edit-after-voice")) };
}
$("edit-toggle").onclick = () => {
  const run = chosenRun(), lang = state.lang;
  const scene = run?.plan?.scenes?.find((s) => s.id === $("scene-select").value);
  if (!scene) return;
  state.sceneId = scene.id;
  $("player").pause(); seekScene(scene.id);
  const model = typeof run.model === "string" ? run.model : run.model?.requested;
  clearReadingPreview();
  const draft = run.status === "script_ready";
  const silent = scene.asset === "authored" && !scene[lang]?.narration;
  state.editTarget = Object.freeze({ caseId: state.detail.id, parent: run.id, lang, model, sceneId: scene.id, draft, silent });
  $("edit-target").textContent = [languageName[lang], editionLabel(run, lang), $("scene-select").selectedOptions[0].textContent].join("　/　");
  $("edit-narration").value = scene[lang]?.narration || "";
  $("edit-narration").disabled = silent;
  $("silent-duration").hidden = $("edit-silent").disabled = !silent;
  $("edit-silent").value = silent ? scene.silentSeconds : "";
  const timing = $("edit-timing");
  timing.hidden = timing.disabled = lang !== "ja" || silent;
  $("edit-before-voice").value = scene.visualTiming?.beforeVoice ?? scene.leadSeconds ?? "";
  $("edit-after-voice").value = scene.visualTiming?.afterVoice ?? scene.tailSeconds ?? "";
  const pronunciation = $("pronunciation");
  pronunciation.hidden = pronunciation.disabled = lang !== "ja" || silent;
  $("reading-rows").replaceChildren();
  if (lang === "ja") for (const row of scene.ja.readings || []) addReading(row.text, row.kana);
  $("edit-reason").value = ""; $("edit-form").hidden = false;
  $("edit-submit").textContent = draft ? "修正した台本を新しい試行に保存" : languageName[lang] + "版だけ再生成";
  $("edit-draft").hidden = draft;
  $("edit-narration").focus();
};
$("edit-cancel").onclick = closeEdit;
formAction("edit-form", async (version, action) => {
  const target = state.editTarget;
  if (!target || target.caseId !== state.detail?.id) return;
  const { parent, model, lang, sceneId } = target;
  const payload = { parent, model, lang, sceneId, narration: trim($("edit-narration").value), reason: trim($("edit-reason").value) };
  if (lang === "ja") {
    payload.readings = currentReadings();
    if (target.silent) payload.silentSeconds = $("edit-silent").valueAsNumber;
    else payload.visualTiming = currentTiming();
  }
  if (action === "draft") payload.scriptFirst = true;
  const result = await submitRun("edit." + target.caseId, detailPath("/runs"), payload);
  if (state.routeVersion !== version) return;
  state.resumeAfter = result.runId;
  if (state.editTarget === target) closeEdit();
  await reloadDetail(); notify(target.draft || payload.scriptFirst ? "修正した台本を新しい試行に保存しました。" : "修正した言語の再生成を受け付けました。");
});
formAction("author-draft-form", async (version) => {
  const run = chosenRun(), lang = state.lang;
  const input = $("author-draft");
  if (!run || input.dataset.edition !== run.id + "." + lang) return;
  if (trim(input.value) === run.plan.authorDraft[lang]) { notify("台本は保存済みです。"); return; }
  const result = await submitRun("draft." + state.detail.id, detailPath("/runs"), {
    parent: run.id, model: run.model, lang, draftText: input.value, reason: "確認用の台本を手直し"
  });
  if (state.routeVersion !== version) return;
  state.resumeAfter = result.runId;
  await reloadDetail(); notify("修正した台本を新しい試行に保存しました。");
});
formAction("rerun-form", async (version, action) => {
  const profile = selectedProfile("rerun");
  if (!profile) return;
  const target = state.rerunParent, language = $("rerun-language").value;
  const parent = target?.runId || chosenRun(language === "en" ? "en" : "ja")?.id || orderedRuns()[0]?.id;
  const payload = { model: profile.id, parent, reason: trim($("rerun-reason").value), language,
    productionMode: $("rerun-mode").value, scriptFirst: action !== "video",
    ...shortPrompts.rerun.payload(), ...finishForms.rerun.payload() };
  if (target?.reviseEdition) payload.reviseEdition = true;
  if (manualFinishRequested()) {
    payload.manualFinish = true;
    payload.finishPromptVersion = manualFinishEditor.version();
  }
  const result = await submitRun("rerun." + state.detail.id, detailPath("/runs"), payload);
  if (state.routeVersion !== version) return;
  state.resumeAfter = result.runId; setRerunParent(null); $("rerun-reason").value = ""; $("rerun-panel").open = false;
  finishForms.rerun.reset(); shortPrompts.rerun.reset();
  await reloadDetail(); notify(productionLanguage[payload.language] + (payload.scriptFirst ? "の台本" : "の動画") + "の生成を受け付けました。");
});
$("short-open").onclick = () => {
  finishForms.short.reset();
  shortPrompts.short.reset();
  const run = chosenRun(), lang = state.lang;
  const form = $("short-form");
  Object.assign(form.dataset, {caseId: state.detail.id, parent: run.id, language: lang});
  state.shortVoice = null;
  $("short-target").textContent = languageName[lang] + "「" + run.plan.titles[lang] + "」から別案件として制作";
  const profile = modelCatalog("short").find((m) => m.id === run.model && m.available);
  if (profile) {
    $("short-model").value = profile.modelId;
    renderEfforts("short", profile.effort);
  }
  form.hidden = false;
  refreshGenerationButtons();
  $("short-model").focus();
};
$("short-cancel").onclick = () => { $("short-form").hidden = true; };
formAction("short-form", async (version, action) => {
  const {caseId, parent, language} = $("short-form").dataset;
  const model = selectedProfile("short");
  if (!model || caseId !== state.detail?.id || parent !== chosenRun()?.id || language !== state.lang) return;
  const result = await submitRun("short." + caseId, detailPath("/shorts"), {
    parent, language, model: model.id, scriptFirst: action === "script",
    ...shortPrompts.short.payload(), ...finishForms.short.payload(), ...voicePayload(language, state.shortVoice)
  });
  await refreshCases();
  if (version === state.routeVersion) location.hash = caseHash(result.id);
});
$("adapt-open").onclick = () => {
  const run = chosenRun();
  if (state.lang !== "ja" || !run?.editions?.ja?.video || state.detail.reference) return;
  finishForms.adapt.reset();
  state.adaptTarget = Object.freeze({ caseId: state.detail.id, parent: run.id });
  $("adapt-mode-field").hidden = run.productionMode === authorMode;
  $("adapt-mode").value = authorMode;
  $("adapt-target").textContent = "元の日本語版　" + editionLabel(run, "ja") + "　" + run.plan.titles.ja;
  renderModelForm("adapt");
  const profile = modelCatalog("adapt").find((m) => m.id === run.model && m.available);
  if (profile) {
    $("adapt-model").value = profile.modelId;
    renderEfforts("adapt", profile.effort || "default");
  }
  $("adapt-form").hidden = false; refreshGenerationButtons(); $("adapt-model").focus();
};
$("adapt-cancel").onclick = closeAdapt;
formAction("adapt-form", async (version, action) => {
  const target = state.adaptTarget;
  const profile = selectedProfile("adapt");
  if (!target || target.caseId !== state.detail?.id || !profile) return;
  const payload = { parent: target.parent, language: "en", model: profile.id, scriptFirst: action !== "video" };
  if ($("adapt-mode").value === authorMode) payload.productionMode = authorMode;
  Object.assign(payload, finishForms.adapt.payload());
  const result = await submitRun("adapt." + target.caseId, detailPath("/runs"), payload);
  if (state.routeVersion !== version) return;
  if (state.adaptTarget === target) {
    state.resumeAfter = result.runId;
    closeAdapt();
    finishForms.adapt.reset();
  }
  await reloadDetail(); notify("選んだ日本語版から英語の" + (payload.scriptFirst ? "台本" : "動画") + "の制作を開始しました。");
});
async function loadModels() {
  try {
    const data = await api("/api/models");
    state.models = data.items || [];
    state.authorModels = data.authorItems || state.models;
    state.scheduleModels = data.schedule;
    renderModels();
  } catch (err) {
    state.models = []; state.authorModels = []; state.scheduleModels = {items: [], default: null};
    renderModels(err.message);
    notify("モデル設定を取得できませんでした。 " + err.message, true, loadModels);
  } finally {
    loadEnglishBatchModels();
    if (!$("youtube-schedule-view").hidden) drawYoutubeSchedule(state.routeVersion);
  }
}
window.addEventListener("hashchange", route);
if (location.hash && location.hash !== "#home") {
  refreshCases().catch((e) => notify(e.message, true, () => refreshCases().catch((err) => notify(err.message, true))));
}
loadModels();
refreshGenerationButtons();
route();
