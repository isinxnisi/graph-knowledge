# Plunode 開発・運用の統合一覧

観測：**2026-12-11T04:46:59+09:00**（JST）。30分周期・AI呼出し0。確認時点の記録です。90分以上古い場合は現在稼働を保証しません。
手動の予定・名前は [WORK_SESSIONS.json](WORK_SESSIONS.json) をこのbranchで編集。自動更新はこのMarkdownだけを変更します。
<!-- work-status:7b3f2dde9b998dc83539312ad18b0dfcf2025179eaade94e3adcbc0c46050b8a day:2026-12-11 -->

## A. 作業セッション

状態順：進行中 → 予定 → 保留 → 完了。

| セッション | 状態 | 現在の段階 | 次の対応 | 環境ID／根拠 |
|---|---|---|---|---|
| AI育成ラボ | 進行中 | AI-LAB:実装を開始／隔離初版・main統合・beta表示検証済み | 実コメント生成・実推論／学習は別工程。本番反映は未実施 | lab, beta, main, kev / [根拠](https://github.com/isinxnisi/graph-knowledge/blob/main/docs/verification/AI_LAB_BETA_20261025.md) |
| データ収集・受入 | 進行中 | Issue #5 子の比較集合修復を既存Workerへ反映。通常次枠での終了確認待ち | 通常Worker結果を確認し、候補・根拠の正式受入は人間が判断 | wsl, collection, kg-public / [根拠](https://github.com/isinxnisi/graph-knowledge/blob/main/docs/verification/ISSUE5_COLLECTION_COMPARISON_20261025.md) |
| データ公開・配送 | 進行中 | Issue #33 配送済み。正式受入後の候補準備から承認待ちへの自動接続を導入 | 既存health・公開承認待ちを確認。新しい本番applyは人間の署名後 | wsl, publication, production / [根拠](https://github.com/isinxnisi/graph-knowledge/issues/33) |
| ルーム基盤 | 予定 | 期限付きルーム・招待通知の構想。設計チャット「個別チャット設計案」で検討中 | 実装着手前に仕様を整理（実装承認を意味しない） |  / 2026-10-25の既存設計セッションを参照 |
| 検索・Graph改善 | 保留 | Discovery・プリセットを既存betaで利用。サービス全体のUX課題を整理セッションあり | 次の変更対象を人間が選定。自動着手しない | main, beta, production / [根拠](https://github.com/isinxnisi/graph-knowledge/blob/main/docs/PROJECT_CONTEXT.md) |

<details><summary>完了した作業</summary>

| セッション | 状態 | 現在の段階 | 次の対応 | 環境ID／根拠 |
|---|---|---|---|---|
| コミュニティ基盤 | 完了 | 第1弾・サイト運営を本番公開済み（2026-10-25記録） | 日常運用。C2掲載・Graph連携は後続 | production, beta, member-beta, community-preview / [根拠](https://github.com/isinxnisi/graph-knowledge/blob/main/docs/verification/COMMUNITY_PRODUCTION_20261025.md) |
| 統合管理一覧 | 完了 | 初版導入・30分定期起動・GitHub反映を確認済み | 通常更新で維持。新しい予定はこのJSONへ追加 | windows, wsl, main / [根拠](https://github.com/isinxnisi/graph-knowledge/blob/main/WORK_STATUS.md) |

</details>

## B. 実行環境・サーバー

接続・配置は設定情報、観測結果は確認時点の実測です。

### 公開先・確認先

| 環境・用途 | 接続・配置（設定） | 観測結果 | 利用セッション |
|---|---|---|---|
| ローカルWeb／Tunnel<br>ID: beta<br>日常確認・実beta<br>Next.js／共有Cloudflare Tunnel | port: 3200<br>[URL](https://graph-beta.isinxnisi.com/)<br>worktree: main | 取得失敗・現在状態未確認 | コミュニティ基盤<br>AI育成ラボ<br>検索・Graph改善 |
| VPS本番<br>ID: production<br>正式公開<br>Web／公開KG（内部状態は未確認） | port: 3200<br>[URL](https://plunode.net)<br>worktree: VPS配置記録。local worktreeではない | HTTP 200<br>revision f5dbf83f<br>VPS内部未確認 | コミュニティ基盤<br>検索・Graph改善<br>データ公開・配送 |

### サービス・作業環境

| 環境・用途 | 接続・配置（設定） | 観測結果 | 利用セッション |
|---|---|---|---|
| main worktree<br>ID: main<br>本線ソース・beta実行元<br>Next.js | port: 3200<br>[URL](https://graph-beta.isinxnisi.com/)<br>worktree: main | 3200: 待受なし | AI育成ラボ<br>検索・Graph改善<br>統合管理一覧 |
| ローカル公開KG<br>ID: kg-public<br>既存収集比較snapshot<br>Neo4j | port: 7481, 7694<br>worktree: mainのCompose（本番KGとは別） | 7481: 待受なし<br>7694: 待受なし | データ収集・受入 |
| beta会員DB<br>ID: member-beta<br>本番と独立したbeta会員<br>PostgreSQL | port: 55433<br>worktree: mainのCompose | 55433: 待受あり・プロセス未同定 | コミュニティ基盤 |
| AIラボ隔離<br>ID: lab<br>検証済み初版を保全<br>隔離worktree・公開画面はbeta | worktree: graph-ai-lab / graph-ai-lab-publication | 設定・記録のみ／現在状態未確認 | AI育成ラボ |
| 収集runtime<br>ID: collection<br>収集・受入・レビュー<br>CollectionWorker（source互換973c7b0＋検証済み差分） | worktree: 専用runtime／mainとは別 | 設定・記録のみ／現在状態未確認 | データ収集・受入 |
| 公開runtime<br>ID: publication<br>候補準備・署名済み配送<br>Publication Delivery | worktree: 固定インストールコード | 設定・記録のみ／現在状態未確認 | データ公開・配送 |
| 共有Kev<br>ID: kev<br>既存の独立service（この一覧は呼出しなし）<br>Kev service | port: 8009, 8089<br>worktree: 別プロジェクト。今回変更なし | 8009: 待受あり・プロセス未同定<br>8089: 待受あり・プロセス未同定 | AI育成ラボ |
| コミュニティ架空試作<br>ID: community-preview<br>設定・過去の比較用（実会員とは別）<br>隔離Next prototype | port: 3275<br>[URL](https://graph-com.isinxnisi.com/)<br>worktree: prototypes/community-connected（記録） | 3275: 待受なし | コミュニティ基盤 |
| 凍結比較環境<br>ID: frozen<br>過去の比較環境（稼働は実測参照）<br>凍結Web | port: 3210, 3211, 3212, 3213, 3214, 3215<br>worktree: 旧凍結配置／現worktree未確認 | 3210: 待受なし<br>3211: 待受なし<br>3212: 待受なし<br>3213: 待受なし<br>3214: 待受なし<br>3215: 待受なし | — |

### ホスト・共通基盤

| 環境・用途 | 接続・配置（設定） | 観測結果 | 利用セッション |
|---|---|---|---|
| Windows PC<br>ID: windows<br>起動元・Task Scheduler<br>専用通常ユーザーtask | worktree: なし | Windows観測 2026-12-11T04:46:56+09:00 | 統合管理一覧 |
| WSL Ubuntu<br>ID: wsl<br>Python／Git／Worker<br>既存WSL | worktree: 複数（実測表参照） | WSL観測済み（この時点のみ） | データ収集・受入<br>データ公開・配送<br>統合管理一覧 |
| Docker Desktop／WSL<br>ID: docker<br>既存DB・共有service<br>既存container（停止分は維持） | worktree: Compose設定は既存記録参照 | 対象12稼働／4停止 | — |
| Cloudflare Tunnel<br>ID: tunnel<br>beta公開経路<br>cloudflared（Windows／共有container） | [URL](https://graph-beta.isinxnisi.com/)<br>worktree: なし | Windows cloudflared 1プロセス／公開経路はbetaのHTTP参照 | — |


<details><summary>worktree・branchの実測（絶対パス非公開）</summary>

| worktree名 | branch | HEAD | 所在 |
|---|---|---|---|
| main | main | 2f7c816a | 存在 |
| graph-issue75-theme-foundation | codex/timeline-ui-locale | 90e24820 | 存在 |
| 7.graph-knowledge | codex/issue33-publication-gate | 0819b3f6 | 未到達／prunable記録 |
| 7.graph-knowledge | codex/issue34-saved-evidence-acceptance | 7df210ff | 未到達／prunable記録 |
| 7.graph-knowledge | (detached) | d1e3b996 | 未到達／prunable記録 |
| graph-knowledge-autopilot | autopilot/20261008-20261014 | 5c357e44 | 存在 |

</details>

## C. Worker・自動処理

Windows task観測時刻：2026-12-11T04:46:56+09:00。

| 処理／目的 | task観測状態／終了結果 | 周期／次回 | 最終起動（観測時） |
|---|---|---|---|
| Afterglow-LoginRecovery / ログオン復帰 | Ready / 0 | Logon / None | 2026-12-03T21:43:31.0000000+09:00 |
| GraphKnowledge-Autopilot / 自動開発 | Disabled / 0 | PT2H / None | 2026-10-10T10:00:02.0000000+09:00 |
| Plunode-CollectionWorker / 収集／正式受入（依頼別・同一Worker） | Running / 2147946720 | PT1M,Logon / 2026-12-11T04:47:30.0000000+09:00 | 2026-12-11T04:46:31.0000000+09:00 |
| Plunode-Publication-Delivery / 公開候補準備／承認済み配送 | Ready / 1 | Logon,PT5M / 2026-12-11T04:50:22.0000000+09:00 | 2026-12-11T04:45:23.0000000+09:00 |
| Plunode-WorkStatus / 一覧の観測・差分反映（AIなし） | Running / 267009 | PT30M / 2026-12-11T05:16:46.0000000+09:00 | 2026-12-11T04:46:48.0000000+09:00 |

task結果267009は実行中を意味し、終了成功ではありません。表の次回時刻を過ぎた場合は新しい観測を待ってください。

CollectionWorker記録：online（health観測 2026-12-10T18:34:07+00:00）。実処理 なし、pause なし。
許可枠：03:00–07:00 JST / 09:00–12:00 JST / 15:00–18:00 JST、既存10分休憩を維持。
catalog同期：blocked-review-required（固定runtimeとの差異の確認事項。自動修復しません）。
公開候補準備の既存health：preparation-stopped（記録時刻 2026-12-03T21:44:02+09:00）。

## D. データ収集・受入・公開

| 区分 | 件数・状態 |
|---|---|
| Worker依頼（履歴を含む） | completed: 3依頼<br>retry-wait: 24依頼<br>waiting-control: 21依頼<br>waiting-lock: 14依頼 |
| 収集・レビューの継続待ち／実行中 | 59依頼<br>実処理: なし |
| 未受入の保存レビュー候補 | 17 Claim |
| 保存された保留（旧記録を含む） | 3 Claim<br>40作品（旧準備記録） |
| 正式受入済み | 87 Claim / 12 receipts |
| 公開済み（正式受入分） | 87 Claim（照合記録） |
| 正式未公開／公開待ち | 0 Claim |
| 公開配送 | completed, completed, completed |

正式受入・公開の件数はClaim単位です。保存レビュー・旧保留・依頼履歴は、現在の残件数とは区別しています。
未取得の保存レビュー: 1件（候補数は取得できた範囲）。
公開件数の照合記録: 2026-10-30T18:45:50+09:00。台帳または公開版が変わった場合、公開待ちは未確認に戻ります。

現在の公開API revision：f5dbf83f-c89e-4e40-95ee-57957016089f（全公開KGの現在版）。正式受入分51等の件数とKG全体の件数は別です。

<details><summary>待機・保留・停止の依頼（旧停止も保持）</summary>

| 依頼 | 種別／状態 | 試行 | 元状態の記録時刻 |
|---|---|---|---|
| issue-25-manga23-20261019 | issue-prepare / waiting-lock | 1 | 2026-12-10T19:42:10+00:00 |
| issue-25-manga23-20261019-repair1 | issue-prepare / waiting-lock | 1 | 2026-12-10T19:42:02+00:00 |
| issue-25-manga23-20261019-repair1-batch-01 | collect-review / waiting-control | 1 | 2026-12-10T19:46:05+00:00 |
| issue-25-manga23-20261019-repair1-batch-02 | collect-review / waiting-control | 1 | 2026-12-10T19:46:12+00:00 |
| issue-25-manga23-20261019-repair1-batch-03 | collect-review / waiting-control | 1 | 2026-12-10T19:46:19+00:00 |
| issue-25-manga23-20261019-repair1-batch-04 | collect-review / waiting-control | 1 | 2026-12-10T19:46:25+00:00 |
| issue-25-manga23-20261019-repair1-batch-05 | collect-review / waiting-control | 1 | 2026-12-10T19:46:31+00:00 |
| issue-25-manga23-20261019-repair1-batch-06 | collect-review / waiting-control | 1 | 2026-12-10T19:46:37+00:00 |
| issue-25-manga23-20261019-repair1-batch-07 | collect-review / waiting-control | 1 | 2026-12-10T19:46:43+00:00 |
| issue-25-manga23-20261019-repair1-batch-08 | collect-review / waiting-control | 1 | 2026-12-10T19:46:50+00:00 |
| issue-25-manga23-20261019-repair1-batch-09 | collect-review / retry-wait | 1 | 2026-12-10T18:31:30+00:00 |
| issue-25-manga23-20261019-repair1-batch-10 | collect-review / retry-wait | 1 | 2026-12-10T18:31:37+00:00 |
| issue-25-utc-recovery-01 | collect-review / retry-wait | 1 | 2026-12-10T18:31:43+00:00 |
| issue-25-utc-recovery-02 | collect-review / retry-wait | 1 | 2026-12-10T18:31:51+00:00 |
| issue-25-utc-recovery-03 | collect-review / retry-wait | 1 | 2026-12-10T18:31:57+00:00 |
| issue-25-utc-recovery-04 | collect-review / retry-wait | 1 | 2026-12-10T18:32:03+00:00 |
| issue-25-utc-recovery-05 | collect-review / retry-wait | 1 | 2026-12-10T18:32:11+00:00 |
| issue-25-utc-recovery-06 | collect-review / retry-wait | 1 | 2026-12-10T18:32:17+00:00 |
| issue-25-utc-recovery-07 | collect-review / retry-wait | 1 | 2026-12-10T18:32:24+00:00 |
| issue-25-utc-recovery-08 | collect-review / retry-wait | 1 | 2026-12-10T18:32:30+00:00 |
| issue-25-utc-recovery-09 | collect-review / retry-wait | 1 | 2026-12-10T18:32:36+00:00 |
| issue-16-adachi-three-20261025 | issue-prepare / waiting-lock | 1 | 2026-12-10T19:41:51+00:00 |
| issue-5-dot-tezuka-adolf-20261025 | issue-prepare / waiting-lock | 1 | 2026-12-10T19:43:39+00:00 |
| issue-5-dot-tezuka-adolf-20261025-batch-01 | collect-review / retry-wait | 6 | 2026-12-10T18:33:04+00:00 |
| issue-42-dot-matsumoto-three-20261026 | issue-prepare / waiting-lock | 6 | 2026-12-10T19:42:20+00:00 |
| issue-42-matsumoto-recovery-20261026 | issue-prepare / waiting-lock | 1 | 2026-12-10T19:42:34+00:00 |
| issue-42-matsumoto-recovery-20261026-batch-01 | collect-review / retry-wait | 1 | 2026-12-10T18:32:41+00:00 |
| issue-46-dot-aoyama-three-20261027 | issue-prepare / waiting-lock | 1 | 2026-12-10T19:42:50+00:00 |
| issue-47-dot-yukimura-two-20261027 | issue-prepare / waiting-lock | 9 | 2026-12-10T19:43:10+00:00 |
| issue-46-dot-aoyama-three-20261027-batch-01 | collect-review / retry-wait | 1 | 2026-12-10T18:32:47+00:00 |
| issue-48-dot-toriyama-three-20261027 | issue-prepare / waiting-lock | 2 | 2026-12-10T19:43:19+00:00 |
| issue-48-dot-toriyama-three-20261027-batch-01 | collect-review / retry-wait | 1 | 2026-12-10T18:32:53+00:00 |
| issue-49-dot-hara-souten-20261027 | issue-prepare / waiting-lock | 1 | 2026-12-10T19:43:30+00:00 |
| issue-49-dot-hara-souten-20261027-batch-01 | collect-review / retry-wait | 1 | 2026-12-10T18:32:58+00:00 |
| issue-50-dot-endo-tista-20261027 | issue-prepare / waiting-lock | 6 | 2026-12-10T19:43:48+00:00 |
| issue-51-dot-araki-rohan-20261027 | issue-prepare / waiting-lock | 1 | 2026-12-10T19:43:56+00:00 |
| issue-56-dot-urushibara-two-20261028 | issue-prepare / waiting-lock | 1 | 2026-12-10T19:44:05+00:00 |
| issue-56-dot-urushibara-two-20261028-batch-01 | collect-review / retry-wait | 1 | 2026-12-10T18:33:09+00:00 |
| issue-57-dot-oshima-two-20261028 | issue-prepare / waiting-lock | 1 | 2026-12-10T19:44:13+00:00 |
| issue-57-dot-oshima-two-20261028-batch-01 | collect-review / retry-wait | 1 | 2026-12-10T18:33:15+00:00 |
| issue-58-dot-takeuchi-two-20261028-batch-01 | collect-review / retry-wait | 1 | 2026-12-10T18:33:21+00:00 |
| issue-59-dot-kubo-two-20261028 | issue-prepare / waiting-control | 2 | 2026-12-10T19:44:36+00:00 |
| issue-59-dot-kubo-two-20261028-batch-01 | collect-review / retry-wait | 1 | 2026-12-10T18:33:28+00:00 |
| issue-60-dot-ichikawa-houseki-20261028 | issue-prepare / waiting-control | 9 | 2026-12-10T19:44:42+00:00 |
| issue-61-dot-gotouge-kimetsu-20261028 | issue-prepare / waiting-control | 7 | 2026-12-10T19:44:48+00:00 |
| issue-62-dot-akutami-jujutsu-20261028 | issue-prepare / waiting-control | 1 | 2026-12-10T19:44:55+00:00 |
| issue-62-dot-akutami-jujutsu-20261028-batch-01 | collect-review / retry-wait | 1 | 2026-12-10T18:33:33+00:00 |
| issue-64-dot-oda-onepiece-20261029 | issue-prepare / waiting-control | 1 | 2026-12-10T19:45:01+00:00 |
| issue-65-dot-inoue-three-20261029 | issue-prepare / waiting-control | 1 | 2026-12-10T19:45:08+00:00 |
| issue-65-dot-inoue-three-20261029-batch-01 | collect-review / retry-wait | 1 | 2026-12-10T18:33:39+00:00 |
| issue-66-dot-togashi-two-20261029 | issue-prepare / waiting-control | 2 | 2026-12-10T19:45:17+00:00 |
| issue-66-dot-togashi-two-20261029-batch-01 | collect-review / retry-wait | 1 | 2026-12-10T18:33:46+00:00 |
| issue-67-dot-mizuki-two-20261029 | issue-prepare / waiting-control | 1 | 2026-12-10T19:45:24+00:00 |
| issue-68-dot-fujikoa-two-20261029 | issue-prepare / waiting-control | 2 | 2026-12-10T19:45:33+00:00 |
| issue-68-dot-fujikoa-two-20261029-batch-01 | collect-review / retry-wait | 1 | 2026-12-10T18:33:52+00:00 |
| issue-69-dot-ishinomori-three-20261029 | issue-prepare / waiting-control | 7 | 2026-12-10T19:45:40+00:00 |
| issue-70-dot-fujikof-doraemon-20261029 | issue-prepare / waiting-control | 7 | 2026-12-10T19:45:46+00:00 |
| issue-71-dot-tezuka-hinotori-com-20261029 | issue-prepare / waiting-control | 1 | 2026-12-10T19:45:54+00:00 |
| issue-73-dot-murata-onepunch-20261030 | issue-prepare / waiting-control | 1 | 2026-12-10T19:45:59+00:00 |

[既存Worker結果](https://github.com/isinxnisi/graph-knowledge/tree/codex/collection-control/collection-control/results)

</details>

## E. 固定運営業務

### データ収集

1. **公開承認**：固定release・receipt集合・revisionの内容を確認して署名。自動一覧は承認しない
2. **収集・正式受入の判断**：既存Issue・reviewの同定／Role／scope／根拠を確認。不足資料は保留を維持


取得失敗：http-beta, http-local。失敗した取得元は現在正常と扱いません。
更新方法・制約：[運用手順](https://github.com/isinxnisi/graph-knowledge/blob/main/WORK_STATUS.md)。秘密情報・内部IP・絶対パスは掲載しません。
