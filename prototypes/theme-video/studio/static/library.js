"use strict";

const productionLibrary = { cases: [], youtube: [], placements: [], trash: false, scroll: {library: 0, trash: 0} };
let libraryPreview = null;
const englishBatch = {open: false, busy: false, selected: new Map(), visible: []};

function englishBatchParent(item) {
  if (item.completedLangs?.includes("en") || item.activeRuns?.some(run => run.langs.includes("en"))) return null;
  return item.completedLangs?.includes("ja") && (item.accepted?.ja || item.models?.ja?.runId);
}

function drawEnglishBatch(visible) {
  const show = !productionLibrary.trash && englishBatch.open;
  $("english-batch-toggle").hidden = productionLibrary.trash;
  $("english-batch-toggle").setAttribute("aria-expanded", String(show));
  $("english-batch-toggle").disabled = englishBatch.busy;
  $("english-batch").hidden = !show;
  englishBatch.visible = show ? visible.filter(englishBatchParent) : [];
  const parents = new Map(englishBatch.visible.map(item => [item.id, englishBatchParent(item)]));
  for (const [id, parent] of englishBatch.selected) {
    if (parents.get(id) !== parent) englishBatch.selected.delete(id);
  }
  const count = englishBatch.selected.size, total = parents.size;
  const all = $("english-batch-all");
  all.checked = total > 0 && count === total;
  all.indeterminate = count > 0 && count < total;
  all.disabled = englishBatch.busy || !total;
  $("english-batch-model").disabled = englishBatch.busy;
  $("english-batch-submit").disabled = englishBatch.busy || !count || !state.authorModels.some(m => m.available);
  $("english-batch-submit").textContent = "選択した" + count + "件の英語動画を生成";
}

function loadEnglishBatchModels() {
  const select = $("english-batch-model"), current = select.value;
  const profiles = state.authorModels.filter(m => m.available);
  select.replaceChildren(option("", "日本語版と同じモデル・強さ"), ...profiles.map(m => option(m.id, m.label)));
  if (profiles.some(m => m.id === current)) select.value = current;
  if (englishBatch.open) drawProductionLibrary();
}

async function queueEnglishBatch() {
  if (englishBatch.busy || !englishBatch.selected.size) return;
  const targets = englishBatch.visible.filter(item => englishBatch.selected.has(item.id))
    .map(item => ({id: item.id, title: item.title, parent: englishBatch.selected.get(item.id)}));
  const model = $("english-batch-model").value;
  const result = $("english-batch-result");
  englishBatch.busy = true;
  result.replaceChildren();
  result.hidden = false;
  const summary = node("p");
  result.append(summary);
  let queued = 0, skipped = 0, failed = 0;
  drawProductionLibrary();
  try {
    for (const target of targets) {
      summary.textContent = "受付中　" + (queued + skipped + failed) + " / " + targets.length + "件";
      try {
        const path = "/api/cases/" + encodeURIComponent(target.id);
        const detail = await api(path);
        const master = detail.runs.find(run => run.id === target.parent);
        const currentParent = detail.accepted?.ja || detail.runs.find(run => run.editions?.ja?.video)?.id;
        if (detail.trashedAt || currentParent !== target.parent || !master?.editions?.ja?.video ||
            detail.completedLangs.includes("en") || detail.runs.some(run => pending(run) && run.langs.includes("en"))) {
          skipped++;
          result.append(node("p", target.title + "　対象の版または制作状況が変わったためスキップ"));
        } else {
          const profile = model || master.model;
          if (!state.authorModels.some(m => m.available && m.id === profile)) throw new Error("制作モデルを選び直してください。");
          // Two tabs submitting this source share a key. A previous failed attempt permits a new one.
          const last = detail.runs.find(run => run.langs.includes("en"));
          await api(path + "/runs", {parent: master.id, language: "en", model: profile, productionMode: authorMode,
            scriptFirst: false, requestId: "bulk-en." + master.id + "." + (last?.id || "first")});
          queued++;
        }
        englishBatch.selected.delete(target.id);
      } catch (error) {
        failed++;
        result.append(node("p", target.title + "　" + error.message));
      }
    }
    summary.textContent = "受付 " + queued + "件 ／ スキップ " + skipped + "件 ／ エラー " + failed + "件";
    if (location.hash === "#library") {
      try { await openProductionLibrary(false, state.routeVersion); }
      catch (error) { result.append(node("p", "一覧の更新に失敗しました。 " + error.message)); }
    }
  } finally {
    englishBatch.busy = false;
    drawProductionLibrary();
  }
}

const youtubeLabels = {
  queued: "送信待ち", uploading: "送信中", processing: "処理中", unknown: "結果確認待ち", uncertain: "結果確認待ち",
  attention: "要対応", failed: "要対応", rejected: "要対応", missing: "YouTubeで削除", private: "非公開", unlisted: "限定公開", public: "公開",
};

const operationLabels = {
  created: "案件を作成",
  generation_requested: "動画生成を受付",
  edition_ready: "動画が完成",
  script_requested: "台本生成を受付",
  script_saved: "台本を保存",
  adopted: "試写版を採用",
  rework: "要修正を記録",
  alternative: "別案で制作を受付",
  resumed: "制作を再開",
  pause_requested: "制作を中断",
  trashed: "ゴミ箱へ移動",
  restored: "ゴミ箱から復元",
  youtube_draft: "YouTube投稿の下書きを保存",
  youtube_queued: "YouTube投稿を受付",
  youtube_uploaded: "YouTubeへ送信",
  youtube_linked: "YouTube動画を登録",
  youtube_privacy: "YouTubeの公開範囲を更新",
  youtube_schedule: "YouTubeの公開予定を更新",
  youtube_description: "YouTubeの概要欄を更新",
  youtube_captions: "YouTube字幕を追加",
  youtube_thumbnail: "YouTubeサムネイルを更新",
  youtube_cancelled: "YouTube投稿を中断",
  youtube_retried: "YouTube投稿を再試行",
  captioned_copy: "投稿用の字幕入り動画を書き出し",
  thumbnail_saved: "サムネイル候補を保存",
  thumbnail_selected: "サムネイル候補を選択",
  placement_changed: "テーマ掲載を更新",
  placement_removed: "テーマ掲載を解除",
};

function libraryActivityLabel(activity) {
  const label = operationLabels[activity?.kind];
  const lang = {ja: "日本語", en: "英語", both: "日英"}[activity?.lang];
  return label && lang ? lang + " · " + label : label || "案件を作成";
}

function libraryScore(rating) {
  const score = node("span", rating ? "★ " + rating : "—", "library-score");
  score.title = rating ? "評価 " + rating + " / 7" : "未評価";
  return score;
}

function libraryViewName() {
  return productionLibrary.trash ? "trash" : "library";
}
function libraryVideoState(job) {
  return job.status === "ready" ? (job.privacy || "ready") : job.status;
}
function libraryStatuses(caseId, collection, type) {
  const content = document.createDocumentFragment();
  for (const lang of ["ja", "en"]) {
    const matches = collection.filter((entry) => entry.caseId === caseId && entry.lang === lang);
    const values = type === "YouTube"
      ? [...new Set(matches.map((job) => youtubeLabels[libraryVideoState(job)] || "確認待ち"))]
      : [...new Set(matches.map((item) => item.environment === "production" ? "正式" : "β"))];
    content.append(node("span", (lang === "ja" ? "日 " : "英 ") + (values.join("・") || "—"), "library-status"));
  }
  return content;
}
function generationTimeLabel(timing) {
  if (!timing || !Number.isFinite(timing.seconds) || timing.seconds <= 0) return "";
  const minutes = Math.max(1, Math.round(timing.seconds / 60));
  const duration = timing.seconds < 60
    ? Math.max(1, Math.round(timing.seconds / 5) * 5) + "秒"
    : minutes >= 60
      ? Math.floor(minutes / 60) + "時間" + (minutes % 60 ? minutes % 60 + "分" : "")
      : minutes + "分";
  return (timing.estimated ? "受付から完成まで" : "生成に") + " 約" + duration;
}

const compactTokens = new Intl.NumberFormat("ja", { notation: "compact", maximumSignificantDigits: 2 });
const recordedTokens = new Intl.NumberFormat("ja");

function tokenUsageDisplay(usage, { scope = "選択中の版", compact = false } = {}) {
  if (!usage) return null;
  const quantities = [
    ["input", "入力"], ["output", "出力"], ["total", "合計"],
    ["cachedInput", "うちキャッシュ読取"], ["cacheWriteInput", "うちキャッシュ書込"],
    ["reasoningOutput", "うち推論出力"],
  ].filter(([key]) => Number.isSafeInteger(usage[key]) && usage[key] >= 0);
  if (!quantities.length) return null;

  const measuredScope = usage.shared ? "日英共通" : scope;
  const label = "トークン" + (usage.partial ? "（一部記録）" : "");
  const format = (formatter, fields) => fields.map(([key, name]) => name + " " + formatter.format(usage[key])).join(" · ");
  const direction = quantities.filter(([key]) => key === "input" || key === "output");
  const visible = compact && direction.length ? direction : quantities;
  const displayScope = usage.shared || !compact ? "（" + measuredScope + "）" : "";
  const display = node("span", label + displayScope + " 約 " + format(compactTokens, visible));
  display.title = label + "（" + measuredScope + "） " + format(recordedTokens, quantities);
  return display;
}

function libraryModels(entries) {
  const content = document.createDocumentFragment();
  const versions = ["ja", "en"]
    .filter((language) => entries?.[language]?.model)
    .map((language) => {
      const version = entries[language];
      return {
        language, runId: version.runId, shared: version.tokenUsage?.shared,
        label: modelLabel(version), time: generationTimeLabel(version.timing),
        tokens: tokenUsageDisplay(version.tokenUsage, { compact: true }),
      };
    });
  if (!versions.length) {
    content.append(node("span", "—"));
    return content;
  }
  const [ja, en] = versions;
  const sharedTokens = en && ja.runId && ja.runId === en.runId && ja.shared && en.shared
    && ja.tokens && ja.tokens.title === en.tokens?.title;
  const same = en && ja.label === en.label && ja.time === en.time
    && (sharedTokens || (!ja.tokens && !en.tokens));
  for (const version of same ? [ja] : versions) {
    const name = node("span", (en && !same ? (version.language === "ja" ? "日 " : "英 ") : "") + version.label, "library-status");
    if (version.time) name.append(node("small", version.time, "library-time"));
    if (version.tokens && (!sharedTokens || version === ja)) {
      version.tokens.className = "library-time";
      name.append(version.tokens);
    }
    content.append(name);
  }
  return content;
}

function libraryCell(row, name) {
  const cell = row.insertCell();
  cell.dataset.label = name;
  return cell;
}
function libraryThumbnail(item) {
  const url = safeUrl(item.thumbnail, true);
  const frame = node(url ? "button" : "span", null, "library-thumb");
  if (url) {
    frame.type = "button";
    frame.setAttribute("aria-label", "「" + item.title + "」を拡大試写");
    frame.setAttribute("aria-haspopup", "dialog");
    frame.dataset.previewCase = item.id;
    frame.onclick = () => openLibraryPreview(item);
    const mark = node("span", "▶", "library-thumb-play");
    mark.setAttribute("aria-hidden", "true");
    frame.append(mark);
  }
  if (url) {
    const img = node("img");
    img.alt = ""; img.src = url; img.loading = "lazy"; img.decoding = "async";
    img.onerror = () => img.remove();
    frame.append(img);
  }
  return frame;
}

function drawProductionLibrary() {
  const rows = $("library-rows"), q = trim($("library-query").value).normalize("NFKC").toLocaleLowerCase();
  const format = $("library-format").value, lang = $("library-lang").value, rating = $("library-rating").value;
  const publication = $("library-publication").value, sort = $("library-sort").value;
  const {cases, youtube, placements} = productionLibrary;
  const visible = cases.filter((item) => {
    const langs = item.completedLangs || [];
    if (q && ![item.title, item.themeTitle].some((value) => String(value || "").normalize("NFKC").toLocaleLowerCase().includes(q))) return false;
    if (format && format !== (item.shortSourceTitle ? "short" : "landscape")) return false;
    if (lang === "both" ? langs.length !== 2 : lang === "none" ? langs.length > 0 : lang && !langs.includes(lang)) return false;
    if (rating !== "" && Number(rating) !== (item.rating || 0)) return false;
    const posted = youtube.filter((job) => job.caseId === item.id);
    const embedded = placements.some((placement) => placement.caseId === item.id);
    if (publication === "published") return embedded;
    if (publication === "unpublished") return !embedded;
    if (publication === "pending") return posted.some((job) => ["queued", "uploading", "processing", "unknown", "uncertain"].includes(job.status));
    return !publication || posted.some((job) => libraryVideoState(job) === publication);
  }).sort((left, right) => {
    let order = 0;
    if (sort === "rating") order = (right.rating || 0) - (left.rating || 0);
    if (sort === "theme") order = left.themeTitle.localeCompare(right.themeTitle, "ja");
    if (sort === "updated") order = millis(right.activity?.at || right.created) - millis(left.activity?.at || left.created);
    return order || millis(right.created) - millis(left.created);
  });
  for (const field of ["created", "updated"]) {
    const heading = $("library-" + field + "-heading");
    if (sort === field) heading.setAttribute("aria-sort", "descending");
    else heading.removeAttribute("aria-sort");
  }
  $("library-count").textContent = visible.length + "件 / " + cases.length + "件";
  drawEnglishBatch(visible);
  rows.replaceChildren();
  if (!visible.length) {
    const cell = rows.insertRow().insertCell();
    cell.colSpan = 7;
    cell.className = "library-empty";
    cell.textContent = "該当する案件はありません。";
    return;
  }
  for (const item of visible) {
    const row = rows.insertRow();
    const work = node("div", null, "library-work");
    const parent = englishBatch.open && !productionLibrary.trash && englishBatchParent(item);
    if (parent) {
      const check = node("input", null, "english-batch-check");
      check.type = "checkbox";
      check.setAttribute("aria-label", item.title + "の英語版を生成対象にする");
      check.disabled = englishBatch.busy;
      check.checked = englishBatch.selected.get(item.id) === parent;
      check.onchange = () => {
        if (check.checked) englishBatch.selected.set(item.id, parent);
        else englishBatch.selected.delete(item.id);
        drawEnglishBatch(visible);
      };
      work.append(check);
    }
    const frame = libraryThumbnail(item);
    const text = node("div", null, "library-work-text");
    const titleRow = node("div", null, "library-work-title");
    const title = node("a", item.title);
    title.href = caseHash(item.id);
    title.onclick = () => { productionLibrary.scroll[libraryViewName()] = window.scrollY; };
    titleRow.append(title);
    const adopted = [item.accepted?.ja && "日", item.accepted?.en && "英"].filter(Boolean);
    if (adopted.length) {
      titleRow.append(node("span", "採用済み（" + adopted.join("・") + "）", "library-adopted"));
    }
    const videos = item.activeRuns?.filter(run => !run.scriptFirst);
    if (videos?.length) {
      const badge = node("span", videos.some(run => run.status === "running") ? "生成中" : "待機中", "library-generating");
      badge.title = videos.map(run => run.progress).filter(Boolean).join(" ／ ");
      titleRow.append(badge);
    }
    text.append(titleRow, node("small", item.themeTitle + (item.shortSourceTitle ? " · ショート" : " · 横長")));
    work.append(frame, text);
    libraryCell(row, "").append(work);
    const model = libraryCell(row, "モデル・生成時間・トークン");
    model.className = "library-model-cell";
    model.append(libraryModels(item.models));
    libraryCell(row, "評価").append(libraryScore(item.rating));
    libraryCell(row, "YouTube").append(libraryStatuses(item.id, youtube, "YouTube"));
    libraryCell(row, "テーマ掲載").append(libraryStatuses(item.id, placements, "テーマ掲載"));
    const created = libraryCell(row, "作成日時");
    created.className = "library-created";
    created.textContent = when(item.created);
    const activity = libraryCell(row, "更新日時・直近の操作");
    activity.className = "library-activity";
    const date = node("time", when(item.activity?.at || item.created));
    date.dateTime = item.activity?.at || item.created || "";
    activity.append(date, node("small", libraryActivityLabel(item.activity)));
  }
}
async function openProductionLibrary(trash, version) {
  const [result, delivery] = await Promise.all([
    api("/api/cases" + (trash ? "?trash=1" : "")),
    api("/api/publication/status").catch(() => ({youtube: [], placements: []})),
  ]);
  if (version !== state.routeVersion) return;
  if (!trash) state.cases = result.items;
  Object.assign(productionLibrary, {
    trash, cases: result.items.filter((item) => !item.reference),
    youtube: delivery.youtube, placements: delivery.placements,
  });
  if (trash) $("english-batch-result").hidden = true;
  $("library-title").textContent = trash ? "ゴミ箱" : "制作一覧";
  $("library-active").setAttribute("aria-current", trash ? "false" : "page");
  $("library-trash").setAttribute("aria-current", trash ? "page" : "false");
  state.listOrigin = "library";
  view("library"); drawProductionLibrary();
  document.title = (trash ? "ゴミ箱" : "制作一覧") + " | Plunode 映像制作室";
  requestAnimationFrame(() => window.scrollTo(0, productionLibrary.scroll[libraryViewName()]));
}
async function editLibraryItem(data, changes) {
  if (state.detail?.id !== data.id) return;
  const path = detailPath("/library");
  try {
    await api(path, changes);
    await refreshCases();
    if (state.detail?.id !== data.id) return;
    if (changes.action) location.hash = changes.action === "restore" ? "#library" : "#trash";
    else {
      await reloadDetail();
      if (state.detail?.id === data.id) {
        drawCaseOrganization(state.detail);
        $("case-rating").querySelector('[aria-pressed="true"]')?.focus();
        notify("作品の評価を保存しました。");
      }
    }
  } catch (error) { notify(error.message, true); }
}
function drawCaseOrganization(data) {
  $("case-organize").hidden = Boolean(data.reference);
  if (data.reference) {
    $("trash-impact").hidden = true;
    return;
  }
  const trashed = Boolean(data.trashedAt), stars = $("case-rating");
  const back = $("case-library-back");
  back.href = trashed ? "#trash" : "#" + state.listOrigin;
  back.textContent = trashed ? "ゴミ箱へ戻る" : state.listOrigin === "themes" ? "テーマ別動画へ" : "制作一覧へ";
  drawProductionStars(stars, data.rating, trashed, (rating) => editLibraryItem(data, {rating}));
  $("case-trash-action").textContent = trashed ? "復元する" : "ゴミ箱へ";
  $("case-trash-action").hidden = data.purgeState === "purging";
  $("case-trash-action").onclick = () => editLibraryItem(data, {action: trashed ? "restore" : "trash"});
  const impact = data.purgeImpact, blocked = Boolean(impact?.blockers?.length), purge = $("case-purge-action");
  purge.hidden = !trashed; purge.disabled = blocked;
  purge.onclick = () => {
    if (window.confirm("「" + data.title + "」のローカル制作データを完全に削除しますか？")) {
      editLibraryItem(data, {action: "purge", confirm: true});
    }
  };
  $("trash-impact").hidden = !trashed;
  $("trash-impact").textContent = impact
    ? [Math.round(impact.bytes / 1048576) + " MB", impact.runCount + "試行", ...(impact.blockers || [])].join(" ・ ")
    : "ゴミ箱にある案件です。";
}
document.getElementById("library-filter").addEventListener("input", drawProductionLibrary);
document.getElementById("english-batch-toggle").onclick = () => {
  englishBatch.open = !englishBatch.open;
  $("english-batch-result").hidden = true;
  drawProductionLibrary();
};
document.getElementById("english-batch-all").onchange = event => {
  englishBatch.selected.clear();
  if (event.target.checked) {
    for (const item of englishBatch.visible) englishBatch.selected.set(item.id, englishBatchParent(item));
  }
  drawProductionLibrary();
};
document.getElementById("english-batch-submit").onclick = queueEnglishBatch;
document.getElementById("library-filter").addEventListener("submit", (event) => event.preventDefault());


function drawProductionStars(container, rating, disabled, save) {
  container.replaceChildren();
  for (let value = 1; value <= 7; value++) {
    const star = node("button", value <= rating ? "★" : "☆", "rating-star");
    star.type = "button";
    star.setAttribute("aria-label", value + "つ星");
    star.setAttribute("aria-pressed", String(value === rating));
    star.dataset.rating = String(value);
    star.disabled = Boolean(disabled);
    star.onclick = () => save(value === rating ? null : value, value);
    container.append(star);
  }
}

function closeLibraryPreview() {
  if ($("library-preview").open) $("library-preview").close();
}

function previewStars(open, disabled = false) {
  drawProductionStars($("library-preview-rating"), open.item.rating, disabled || open.item.trashedAt, async (rating, key) => {
    if (open.saving || libraryPreview !== open) return;
    open.saving = true;
    const feedback = $("library-preview-feedback");
    previewStars(open, true);
    try {
      const result = await api("/api/cases/" + encodeURIComponent(open.item.id) + "/library", {rating});
      open.item.rating = result.rating;
      const listed = productionLibrary.cases.find((item) => item.id === open.item.id);
      if (listed) listed.rating = result.rating;
      if (state.routeVersion === open.version) {
        if (!$("library-view").hidden) drawProductionLibrary();
        else if (!$("themes-view").hidden) drawThemeVideoList();
      }
      if (libraryPreview === open) feedback.textContent = "評価を保存しました。";
    } catch (error) {
      if (libraryPreview === open) feedback.textContent = error.message;
    } finally {
      open.saving = false;
      if (libraryPreview === open) {
        previewStars(open);
        $("library-preview-rating").querySelector('[data-rating="' + key + '"]')?.focus();
      }
    }
  });
}

async function openLibraryPreview(item) {
  const dialog = $("library-preview"), video = $("library-preview-video"), status = $("library-preview-status");
  if (dialog.open) return;
  const open = {item, version: state.routeVersion, saving: false};
  libraryPreview = open;
  $("library-preview-title").textContent = item.title;
  $("library-preview-time").hidden = true;
  $("library-preview-feedback").textContent = "";
  $("library-preview-case").href = caseHash(item.id);
  status.textContent = "読み込み中…";
  video.hidden = true;
  dialog.classList.toggle("vertical", Boolean(item.shortSourceTitle));
  previewStars(open);
  dialog.showModal();
  try {
    const movie = await api("/api/cases/" + encodeURIComponent(item.id) + "/preview");
    if (libraryPreview !== open || !dialog.open) return;
    const videoUrl = safeUrl(movie.video, true);
    if (!videoUrl) throw new Error("試写できる完成映像がありません。");
    $("library-preview-title").textContent = (movie.title || item.title) + " ・ " + languageName[movie.language];
    const duration = generationTimeLabel(movie.timing);
    const tokens = tokenUsageDisplay(movie.tokenUsage);
    const metadata = $("library-preview-time");
    metadata.textContent = duration;
    if (tokens) metadata.append(duration ? "　·　" : "", tokens);
    metadata.hidden = !duration && !tokens;
    $("library-preview-case").href = caseHash(item.id) + "/" + encodeURIComponent(movie.runId) + "/" + encodeURIComponent(movie.language);
    status.textContent = "";
    video.hidden = false;
    setPlayer(video, videoUrl);
    video.play().catch(() => {});
  } catch (error) {
    if (libraryPreview === open) status.textContent = error.message;
  }
}

const libraryDialog = document.getElementById("library-preview");
let libraryBackdropDown = false;
libraryDialog.addEventListener("pointerdown", (event) => { libraryBackdropDown = event.target === libraryDialog; });
libraryDialog.addEventListener("click", (event) => {
  if (libraryBackdropDown && event.target === libraryDialog) closeLibraryPreview();
});
libraryDialog.addEventListener("close", () => {
  if (libraryDialog.open) return;
  const open = libraryPreview;
  libraryPreview = null;
  libraryBackdropDown = false;
  clearPlayer($("library-preview-video"));
  if (open?.version !== state.routeVersion) return;
  const rows = !$("themes-view").hidden ? $("theme-video-groups") : !$("library-view").hidden ? $("library-rows") : null;
  if (rows) {
    [...rows.querySelectorAll("[data-preview-case]")]
      .find((button) => button.dataset.previewCase === open.item.id)?.focus({preventScroll: true});
  }
});
document.getElementById("library-preview-close").addEventListener("click", closeLibraryPreview);
document.getElementById("library-preview-case").addEventListener("click", () => {
  if (!$("themes-view").hidden) rememberThemeVideoPosition();
  closeLibraryPreview();
});
document.getElementById("library-refresh").addEventListener("click", async function () {
  this.disabled = true;
  productionLibrary.scroll[libraryViewName()] = window.scrollY;
  try { await openProductionLibrary(productionLibrary.trash, state.routeVersion); }
  catch (error) { notify(error.message, true); }
  finally { this.disabled = false; }
});


const themeVideoList = { themes: [], cases: [], youtube: [], placements: [], catalogAvailable: false,
  expanded: new Map(), youtubeSelection: new Set(), scroll: 0, descending: false,
  checks: null, pendingChecks: new Set(), checkRevision: 0 };
const themeStages = [1, 2, 3];
const themePublishedDate = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
});

const themeText = (value) => String(value || "").normalize("NFKC").toLocaleLowerCase();
const themeHasVideo = (item) => Boolean(item.completedLangs?.length);
const themeGenerating = (item) => item.activeRuns?.some((run) => run.status === "running" && !run.scriptFirst);

function themeVideoGroups(themes, cases) {
  const groups = new Map(themes.map((theme) => [theme.id, {...theme, current: true, works: []}]));
  for (const item of cases) {
    if (item.reference || !item.themeId) continue;
    if (!groups.has(item.themeId)) {
      groups.set(item.themeId, {id: item.themeId, title: item.themeTitle, current: false, works: []});
    }
    groups.get(item.themeId).works.push(item);
  }
  const direction = themeVideoList.descending ? -1 : 1;
  return [...groups.values()].sort((left, right) => {
    const a = millis(left.firstPublishedAt), b = millis(right.firstPublishedAt);
    return Number(Boolean(b)) - Number(Boolean(a)) || direction * (a - b) || left.id.localeCompare(right.id);
  });
}

function themeVideoWork(item) {
  const row = node("li", null, "theme-video-work");
  const work = node("div", null, "library-work");
  const title = node("a", item.title);
  title.href = caseHash(item.id);
  title.onclick = rememberThemeVideoPosition;
  const text = node("div", null, "library-work-text");
  const name = node("div", null, "library-work-title");
  name.append(title);
  if (themeGenerating(item)) name.append(node("span", "生成中", "library-generating"));
  else if (!themeHasVideo(item)) name.append(node("span", "未完成", "theme-video-muted"));
  const adopted = [item.accepted?.ja && "日", item.accepted?.en && "英"].filter(Boolean);
  if (adopted.length) name.append(node("span", "採用 " + adopted.join("・"), "library-adopted"));
  text.append(name);
  const pick = node("label", null, "theme-youtube-select");
  if (themeHasVideo(item) || themeVideoList.youtube.some((job) => job.caseId === item.id && job.videoId)) {
    const box = node("input");
    box.type = "checkbox";
    box.checked = themeVideoList.youtubeSelection.has(item.id);
    box.setAttribute("aria-label", item.title + "をYouTube作業に選ぶ");
    box.onchange = () => {
      if (box.checked) themeVideoList.youtubeSelection.add(item.id);
      else themeVideoList.youtubeSelection.delete(item.id);
      drawThemeYoutubeActions();
    };
    pick.append(box);
  }
  work.append(pick, libraryThumbnail(item), text);

  const details = node("div", null, "theme-video-spec");
  const langs = item.completedLangs || [];
  details.append(node("span", item.shortSourceTitle ? "ショート" : "横長"),
    node("span", langs.length === 2 ? "日英" : langs.includes("ja") ? "日本語" : langs.includes("en") ? "英語" : "—"));
  const distribution = node("div", null, "theme-video-distribution");
  distribution.setAttribute("aria-label", "YouTube");
  if (themeVideoList.youtube.some((job) => job.caseId === item.id)) {
    distribution.append(node("small", "YouTube"), libraryStatuses(item.id, themeVideoList.youtube, "YouTube"));
  }
  const placements = node("div", null, "theme-video-distribution");
  placements.setAttribute("aria-label", "テーマ掲載");
  if (themeVideoList.placements.some((slot) => slot.caseId === item.id)) {
    placements.append(node("small", "テーマ掲載"), libraryStatuses(item.id, themeVideoList.placements, "掲載"));
  }
  const actions = node("div", null, "theme-video-work-actions");
  const trash = node("button", "ゴミ箱へ", "quiet small theme-video-trash");
  trash.type = "button";
  trash.setAttribute("aria-label", item.title + "をゴミ箱へ");
  trash.onclick = () => openThemeVideoTrash(item);
  actions.append(libraryScore(item.rating), trash);
  row.append(work, details, distribution, placements, actions);
  return row;
}

const themeVideoTrashDialog = document.getElementById("theme-video-trash-dialog");
const themeVideoTrashConfirm = document.getElementById("theme-video-trash-confirm");
const themeVideoTrashCancel = document.getElementById("theme-video-trash-cancel");
let themeVideoTrashTarget = null;
let themeVideoTrashBackdropDown = false;

function openThemeVideoTrash(item) {
  themeVideoTrashTarget = item;
  $("theme-video-trash-title").textContent = item.title;
  $("theme-video-trash-error").textContent = "";
  themeVideoTrashDialog.showModal();
}

themeVideoTrashCancel.addEventListener("click", () => themeVideoTrashDialog.close());
themeVideoTrashDialog.addEventListener("pointerdown", (event) => {
  themeVideoTrashBackdropDown = event.target === themeVideoTrashDialog;
});
themeVideoTrashDialog.addEventListener("click", (event) => {
  if (themeVideoTrashBackdropDown && event.target === themeVideoTrashDialog && !themeVideoTrashConfirm.disabled) {
    themeVideoTrashDialog.close();
  }
});
themeVideoTrashDialog.addEventListener("cancel", (event) => {
  if (themeVideoTrashConfirm.disabled) event.preventDefault();
});
document.getElementById("theme-video-trash-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (themeVideoTrashConfirm.disabled || !themeVideoTrashTarget) return;
  const item = themeVideoTrashTarget;
  themeVideoTrashConfirm.disabled = themeVideoTrashCancel.disabled = true;
  $("theme-video-trash-error").textContent = "";
  try {
    await api("/api/cases/" + encodeURIComponent(item.id) + "/library", {action: "trash"});
    themeVideoList.youtubeSelection.delete(item.id);
    themeVideoList.cases = themeVideoList.cases.filter((entry) => entry.id !== item.id);
    state.cases = state.cases.filter((entry) => entry.id !== item.id);
    themeVideoTrashDialog.close();
    drawThemeVideoList();
    renderNav();
    $("theme-video-refresh").focus({preventScroll: true});
    notify("「" + item.title + "」をゴミ箱に移しました。");
  } catch (error) {
    $("theme-video-trash-error").textContent = error.message;
  } finally {
    themeVideoTrashConfirm.disabled = themeVideoTrashCancel.disabled = false;
  }
});

function rememberThemeVideoPosition() {
  themeVideoList.scroll = window.scrollY;
}

function themeStageFilter(stage) {
  return $("theme-video-stage-" + stage).querySelector("input:checked");
}

function themeStageCriteria() {
  const choices = themeStages.map((stage) => themeStageFilter(stage).value);
  return {choices, active: choices.some(Boolean), exclude: $("theme-video-stage-exclude").checked};
}

function themeStageFilterAllows({choices, active, exclude}, stages) {
  if (!active) return true;
  const matches = choices.every((choice, index) => !choice || stages.includes(themeStages[index]) === (choice === "done"));
  return exclude ? !matches : matches;
}

function themeStageChecks(group, stages) {
  const controls = node("div", null, "theme-video-checks");
  controls.setAttribute("role", "group");
  controls.setAttribute("aria-label", "手動の工程チェック");
  for (const stage of themeStages) {
    const label = node("label", null, "theme-video-check");
    const input = node("input");
    const key = group.id + ":" + stage;
    input.type = "checkbox";
    input.checked = stages.includes(stage);
    input.disabled = !themeVideoList.checks || themeVideoList.pendingChecks.has(key);
    input.dataset.checkKey = key;
    input.setAttribute("aria-label", group.title + "の工程" + stage);
    input.onchange = async () => {
      const checked = input.checked;
      input.disabled = true;
      themeVideoList.pendingChecks.add(key);
      try {
        const saved = await api("/api/theme-video/checks", {themeId: group.id, stage, checked});
        const byTheme = themeVideoList.checks || {};
        const current = new Set(byTheme[group.id] || []);
        if (saved.checked) current.add(stage);
        else current.delete(stage);
        themeVideoList.checks = {...byTheme, [group.id]: [...current]};
        themeVideoList.checkRevision++;
      } catch (error) {
        if (!$("themes-view").hidden) notify(error.message, true);
      } finally {
        themeVideoList.pendingChecks.delete(key);
        const mounted = [...$("theme-video-groups").querySelectorAll("input[data-check-key]")]
          .find((control) => control.dataset.checkKey === key);
        if (mounted && !$("themes-view").hidden) {
          const savedStages = themeVideoList.checks?.[group.id] || [];
          if (!themeStageFilterAllows(themeStageCriteria(), savedStages)) {
            drawThemeVideoList();
            themeStageFilter(stage).focus({preventScroll: true});
          } else {
            mounted.checked = savedStages.includes(stage);
            mounted.disabled = !themeVideoList.checks;
          }
        }
      }
    };
    label.append(input, node("span", stage));
    controls.append(label);
  }
  return controls;
}

async function openThemeOgp(theme) {
  const dialog = node("dialog", null, "theme-ogp-dialog");
  const title = node("h2", theme.title);
  title.id = "theme-ogp-title";
  dialog.setAttribute("aria-labelledby", title.id);
  const controls = node("div", null, "theme-ogp-controls");
  const environment = node("select");
  environment.setAttribute("aria-label", "反映先");
  const language = node("select");
  language.setAttribute("aria-label", "プレビュー言語");
  language.append(option("ja", "日本語"), option("en", "English"));
  const light = node("button", "ライト", "quiet small");
  const dark = node("button", "ダーク", "quiet small");
  const save = node("button", "保存して反映", "primary");
  const refresh = node("button", "読み直す", "quiet small");
  const close = node("button", "閉じる", "quiet small");
  const status = node("p", "", "subtle");
  status.setAttribute("role", "status");
  const image = node("img");
  image.width = 1200; image.height = 630;
  image.alt = "実際のOGPプレビュー";
  image.hidden = true;
  const published = node("div", null, "theme-ogp-published");
  const actions = node("div", null, "theme-ogp-controls");
  actions.append(save, refresh, published, close);
  controls.append(environment, language, node("span", "OGPの配色"), light, dark);
  dialog.append(title, controls, status, image, actions);
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove(), {once: true});
  close.onclick = () => dialog.close();
  dialog.showModal();

  let saved, selected, request, busy = false;
  let previewSequence = 0;
  const url = (extra = {}) => "/api/theme-ogp?" + new URLSearchParams({
    environment: environment.value, themeId: theme.id, locale: language.value, ...extra,
  });
  function update(message) {
    light.setAttribute("aria-pressed", String(selected === "light"));
    dark.setAttribute("aria-pressed", String(selected === "dark"));
    light.disabled = dark.disabled = busy || !saved;
    save.disabled = busy || !saved || selected === saved.palette;
    refresh.disabled = environment.disabled = language.disabled = busy;
    status.textContent = message || (saved && selected !== saved.palette ? "未保存" : saved ? "保存済み" : "読み込み中");
    published.replaceChildren(...(saved ? [externalLink(saved.publicImage, "公開OGPを開く")] : []));
  }
  function preview() {
    if (!saved) return;
    const sequence = ++previewSequence;
    image.hidden = true;
    image.onload = () => { if (sequence === previewSequence) image.hidden = false; };
    image.onerror = () => { if (sequence === previewSequence) update("OGPプレビューを表示できません。"); };
    image.src = url({revision: saved.revision, preview: selected});
  }
  async function read() {
    busy = true; saved = undefined; request = undefined; image.hidden = true;
    previewSequence += 1;
    image.removeAttribute("src");
    update();
    let message;
    try {
      saved = await api(url());
      selected = saved.palette;
      preview();
    } catch (error) {
      message = error.message;
    } finally {
      busy = false;
      update(message);
    }
  }
  function select(palette) {
    if (selected === palette) return;
    selected = palette;
    request = undefined;
    update();
    preview();
  }
  light.onclick = () => select("light");
  dark.onclick = () => select("dark");
  environment.onchange = language.onchange = refresh.onclick = read;
  save.onclick = async () => {
    if (!saved || selected === saved.palette || busy) return;
    request ??= {environment: environment.value, themeId: theme.id, expectedGeneration: saved.generation,
      palette: selected, requestId: crypto.randomUUID()};
    busy = true;
    update("保存中");
    let message;
    try {
      await api("/api/theme-ogp", request);
      const current = await api(url());
      saved = current;
      selected = current.palette;
      message = current.palette === request.palette ? "保存済み・公開OGPを確認できます。" : "最新の保存済み設定を表示しています。";
      request = undefined;
      preview();
    } catch (error) {
      message = error.message;
    } finally {
      busy = false;
      update(message);
    }
  };

  busy = true;
  update();
  try {
    const {environments} = await api("/api/placement/settings");
    const available = environments.filter(item => item.configured);
    if (!available.length) throw new Error("制作室の掲載先接続を確認してください。");
    environment.append(...available.map(item => option(item.id, item.id === "production" ? "正式" : "β")));
    environment.value = available.some(item => item.id === "production") ? "production" : available[0].id;
    await read();
  } catch (error) {
    busy = false;
    update(error.message);
  }
}

function drawThemeVideoList() {
  const results = $("theme-video-groups");
  const q = themeText($("theme-video-query").value.trim());
  const filter = $("theme-video-state").value;
  const stageCriteria = themeStageCriteria();
  $("theme-video-clear").disabled = !q && !filter && !stageCriteria.active && stageCriteria.exclude;
  const groups = themeVideoGroups(themeVideoList.themes, themeVideoList.cases);
  results.replaceChildren();
  let count = 0;
  for (const group of groups) {
    const checks = themeVideoList.checks?.[group.id] || [];
    if (themeVideoList.checks && !themeStageFilterAllows(stageCriteria, checks)) continue;
    const hasVideo = group.works.some(themeHasVideo);
    const generating = group.works.some(themeGenerating);
    if ((filter === "unstarted" && group.works.length) || (filter === "none" && hasVideo)
      || (filter === "ready" && !hasVideo) || (filter === "running" && !generating)) continue;
    const works = !q || themeText(group.title).includes(q) ? group.works
      : group.works.filter((item) => themeText(item.title).includes(q));
    if (q && !themeText(group.title).includes(q) && !works.length) continue;
    count++;

    const block = node("section", null, "theme-video-group");
    const header = node("div", null, "theme-video-header");
    const heading = node("h2");
    const worksList = node("ul", null, "theme-video-works");
    const summary = node("div", null, "theme-video-group-status");
    if (works.length) {
      const toggle = node("button", group.title, "theme-video-toggle");
      toggle.type = "button";
      worksList.id = "theme-video-works-" + count;
      toggle.setAttribute("aria-controls", worksList.id);
      const expand = (open) => {
        worksList.hidden = !open;
        toggle.setAttribute("aria-expanded", String(open));
      };
      expand(Boolean(q) || (themeVideoList.expanded.get(group.id) ?? true));
      toggle.onclick = () => {
        const open = worksList.hidden;
        themeVideoList.expanded.set(group.id, open);
        expand(open);
      };
      heading.append(toggle);
      worksList.append(...works.map(themeVideoWork));
    } else {
      heading.className = "theme-video-empty-heading";
      heading.textContent = group.title;
    }
    if (!group.current && themeVideoList.catalogAvailable) summary.append(node("span", "公開一覧外", "theme-video-muted"));
    if (group.works.length) summary.append(node("span", group.works.length + "件"));
    if (generating) summary.append(node("span", "生成中", "library-generating"));
    if (!hasVideo && !generating) summary.append(node("span", group.works.length ? "完成動画なし" : "制作なし", "theme-video-muted"));
    const date = node("time", null, "theme-video-published");
    if (millis(group.firstPublishedAt)) {
      date.dateTime = group.firstPublishedAt;
      date.title = "初回公開日時 " + new Date(group.firstPublishedAt).toLocaleString("ja-JP", {timeZone: "Asia/Tokyo"});
      date.textContent = themePublishedDate.format(new Date(group.firstPublishedAt));
    }
    const posts = node("a", "X投稿", "text-link theme-video-posts");
    posts.href = "#x-posts/theme/" + encodeURIComponent(group.id);
    const sharing = node("div", null, "theme-video-posts");
    sharing.append(posts);
    if (group.current) {
      const ogp = node("button", "OGP", "theme-video-ogp small");
      ogp.type = "button";
      ogp.setAttribute("aria-label", group.title + "のOGP");
      ogp.onclick = () => openThemeOgp(group);
      sharing.append(ogp);
    }
    header.append(heading, date, summary, sharing, themeStageChecks(group, checks));
    if (group.current) {
      const create = node("button", "＋ 新規制作", "quiet small");
      create.type = "button";
      create.setAttribute("aria-label", group.title + "で新規制作");
      create.onclick = () => {
        themeVideoList.scroll = window.scrollY;
        openFreeTheme(group.id, group.title, group.revision);
      };
      header.append(create);
    }
    block.append(header);
    if (works.length) block.append(worksList);
    results.append(block);
  }
  $("theme-video-count").textContent = count + "件 / " + groups.length + "テーマ";
  drawThemeYoutubeActions();
  if (!count) results.append(node("p", "条件に一致するテーマはありません。", "library-empty"));
}

function themeYoutubeSelection() {
  const cases = new Map(themeVideoList.cases.map((item) => [item.id, item]));
  return [...themeVideoList.youtubeSelection].map((id) => cases.get(id)).filter(Boolean);
}

function drawThemeYoutubeActions() {
  const selected = themeYoutubeSelection();
  $("theme-youtube-count").textContent = selected.length + "件選択";
  $("theme-youtube-post").disabled = !selected.some(themeHasVideo);
  $("theme-youtube-thumbnail").disabled = !themeVideoList.youtube.some((job) =>
    themeVideoList.youtubeSelection.has(job.caseId) && (job.videoId || youtubeUploadPending(job)));
  $("theme-youtube-placement").disabled = !selected.some((item) => item.themeId);
  $("theme-youtube-clear").disabled = !selected.length;
}

async function openThemeVideoList(version) {
  const beforeChecks = themeVideoList.checkRevision;
  const [catalog, production, publication, progress] = await Promise.all([
    api("/api/themes").catch((error) => ({error: error.message})),
    api("/api/cases"),
    api("/api/publication/status").catch(() => ({youtube: [], placements: []})),
    api("/api/theme-video/checks").catch((error) => ({error: error.message})),
  ]);
  if (version !== state.routeVersion) return;
  state.cases = production.items;
  if (themeVideoList.checkRevision === beforeChecks && progress.checks) {
    themeVideoList.checks = progress.checks;
  }
  $("theme-video-stage-filters").disabled = !themeVideoList.checks;
  Object.assign(themeVideoList, {themes: catalog.items || [], cases: production.items,
    youtube: publication.youtube, placements: publication.placements, catalogAvailable: !catalog.error});
  const caseIds = new Set(production.items.map((item) => item.id));
  for (const id of themeVideoList.youtubeSelection) {
    if (!caseIds.has(id)) themeVideoList.youtubeSelection.delete(id);
  }
  const status = $("theme-video-source-status");
  const messages = [];
  const hasPublishedDate = themeVideoList.themes.some((theme) => millis(theme.firstPublishedAt));
  if (catalog.error) messages.push("公開テーマを取得できません。手元の制作案件を表示しています。");
  else if (!hasPublishedDate && themeVideoList.themes.length) messages.push("初回公開日時を取得できません。");
  if (progress.error) {
    messages.push(themeVideoList.checks
      ? "工程チェックを更新できません。前回の状態で絞り込んでいます。"
      : "工程チェックを読み込めません。一覧を更新してください。");
  }
  status.hidden = !messages.length;
  status.textContent = messages.join(" ");
  $("theme-video-order").disabled = !hasPublishedDate;
  state.listOrigin = "themes";
  view("themes");
  drawThemeVideoList();
  document.title = "テーマ別動画 | Plunode 映像制作室";
  requestAnimationFrame(() => window.scrollTo(0, themeVideoList.scroll));
}

document.getElementById("theme-video-filter").addEventListener("submit", (event) => event.preventDefault());
document.getElementById("theme-video-query").addEventListener("input", drawThemeVideoList);
document.getElementById("theme-video-state").addEventListener("change", drawThemeVideoList);
document.getElementById("theme-video-stage-filters").addEventListener("change", drawThemeVideoList);
document.getElementById("theme-youtube-post").onclick = (event) =>
  openYoutubeBatch(event.currentTarget, themeYoutubeSelection(), false);
document.getElementById("theme-youtube-thumbnail").onclick = (event) =>
  openYoutubeBatch(event.currentTarget, themeYoutubeSelection(), true);
document.getElementById("theme-youtube-placement").onclick = (event) =>
  openThemePlacementBatch(event.currentTarget, themeYoutubeSelection());
document.getElementById("theme-youtube-clear").onclick = () => {
  themeVideoList.youtubeSelection.clear();
  drawThemeVideoList();
};
document.getElementById("theme-video-clear").addEventListener("click", function () {
  $("theme-video-filter").reset();
  drawThemeVideoList();
  $("theme-video-query").focus({preventScroll: true});
});
document.getElementById("theme-video-order").addEventListener("click", function () {
  themeVideoList.descending = !themeVideoList.descending;
  this.textContent = themeVideoList.descending ? "公開日時 ↓" : "公開日時 ↑";
  this.setAttribute("aria-label", "公開日時 " + (themeVideoList.descending ? "新しい順。押すと古い順" : "古い順。押すと新しい順"));
  drawThemeVideoList();
});
document.getElementById("theme-video-refresh").addEventListener("click", async function () {
  this.disabled = true;
  rememberThemeVideoPosition();
  try { await openThemeVideoList(state.routeVersion); }
  catch (error) { notify(error.message, true); }
  finally { this.disabled = false; }
});
