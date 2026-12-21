# CollectionWorkerの実行制御

確認: 2026-12-22 03:26:11 JST。

反映済みcontrolRevision: 8／最後の操作: pub-13abfb93-ba2d-44f7-a56b-352aa7ab0ab0-resume。

**interval**／停止モード: なし

日本時間: 03:00〜07:00、09:00〜12:00、15:00〜18:00。ジョブ間10分休憩。

次の開始候補: 2026-12-22 04:31:08 JST

最後の操作SHA-256: 1cef6cdd4cb0e4eca8b60a3ae51c6b25a96271b01ffcac788f41f36a5439bf79

処理中: issue-42-dot-matsumoto-three-20261026

ChatGPTは[未承認の操作雛形](control-template.json)を読み、運営者が明示した操作だけを controls/plunode-wsl/ID.json に新規登録する。

pause-new: 新規開始だけ停止。pause-running: 実行中もチェックポイントから再開できる形で中断。resume: 停止解除。set-windows: windowsを指定して毎日の時間枠を変更。

操作はworker-execution-control-only。収集・知識受入・公開applyの承認ではない。GitHub権限を信頼し、名前だけを本人認証とは扱わない。Issuesの計画本文と実行キューは分離し、購読先の明示的な収集許可だけをhash付き依頼へ変換する。

Issue確認結果:

```json
{
  "collection-control/issue-sources/25.json": {
    "status": "held",
    "reason": "<3>WSL (3935611 - ) ERROR: UtilAcceptVsock:273: accept4 failed 110\n<3>WSL (3935613 - ) ERROR: UtilAcceptVsock:273: accept4 failed 110\nfatal: unable to get password from user\n",
    "checkedAt": "2026-12-21T18:22:34+00:00"
  },
  "collection-control/issue-sources/16.json": {
    "status": "held",
    "reason": "<3>WSL (3935605 - ) ERROR: UtilAcceptVsock:273: accept4 failed 110\n<3>WSL (3935607 - ) ERROR: UtilAcceptVsock:273: accept4 failed 110\nfatal: unable to get password from user\n",
    "checkedAt": "2026-12-21T18:22:12+00:00"
  },
  "collection-control/issue-sources/5.json": {
    "status": "registered: issue-5-dot-tezuka-adolf-20261025",
    "checkedAt": "2026-12-19T19:03:40+00:00"
  },
  "collection-control/issue-sources/42.json": {
    "status": "held",
    "reason": "<3>WSL (3935617 - ) ERROR: UtilAcceptVsock:273: accept4 failed 110\n<3>WSL (3935619 - ) ERROR: UtilAcceptVsock:273: accept4 failed 110\nfatal: unable to get password from user\n",
    "checkedAt": "2026-12-21T18:22:54+00:00"
  },
  "collection-control/issue-sources/46.json": {
    "status": "held",
    "reason": "<3>WSL (3935649 - ) ERROR: UtilAcceptVsock:273: accept4 failed 110\n<3>WSL (3935662 - ) ERROR: UtilAcceptVsock:273: accept4 failed 110\nfatal: unable to get password from user\n",
    "checkedAt": "2026-12-21T18:23:14+00:00"
  },
  "collection-control/issue-sources/47.json": {
    "status": "held",
    "reason": "<3>WSL (3935692 - ) ERROR: UtilAcceptVsock:273: accept4 failed 110\n<3>WSL (3935720 - ) ERROR: UtilAcceptVsock:273: accept4 failed 110\nfatal: unable to get password from user\n",
    "checkedAt": "2026-12-21T18:23:35+00:00"
  },
  "collection-control/issue-sources/48.json": {
    "status": "held",
    "reason": "<3>WSL (3935724 - ) ERROR: UtilAcceptVsock:273: accept4 failed 110\n<3>WSL (3935726 - ) ERROR: UtilAcceptVsock:273: accept4 failed 110\nfatal: unable to get password from user\n",
    "checkedAt": "2026-12-21T18:23:55+00:00"
  },
  "collection-control/issue-sources/49.json": {
    "status": "registered: issue-49-dot-hara-souten-20261027",
    "checkedAt": "2026-12-19T19:03:39+00:00"
  },
  "collection-control/issue-sources/50.json": {
    "status": "registered: issue-50-dot-endo-tista-20261027",
    "checkedAt": "2026-12-20T08:42:20+00:00"
  },
  "collection-control/issue-sources/51.json": {
    "status": "registered: issue-51-dot-araki-rohan-20261027",
    "checkedAt": "2026-12-20T08:42:22+00:00"
  },
  "collection-control/issue-sources/56.json": {
    "status": "registered: issue-56-dot-urushibara-two-20261028",
    "checkedAt": "2026-12-20T08:42:25+00:00"
  },
  "collection-control/issue-sources/57.json": {
    "status": "registered: issue-57-dot-oshima-two-20261028",
    "checkedAt": "2026-12-20T04:02:56+00:00"
  },
  "collection-control/issue-sources/58.json": {
    "status": "registered: issue-58-dot-takeuchi-two-20261028",
    "checkedAt": "2026-12-20T08:32:31+00:00"
  },
  "collection-control/issue-sources/59.json": {
    "status": "registered: issue-59-dot-kubo-two-20261028",
    "checkedAt": "2026-12-20T05:33:20+00:00"
  },
  "collection-control/issue-sources/60.json": {
    "status": "registered: issue-60-dot-ichikawa-houseki-20261028",
    "checkedAt": "2026-12-20T08:33:27+00:00"
  },
  "collection-control/issue-sources/61.json": {
    "status": "registered: issue-61-dot-gotouge-kimetsu-20261028",
    "checkedAt": "2026-12-20T08:13:00+00:00"
  },
  "collection-control/issue-sources/62.json": {
    "status": "registered: issue-62-dot-akutami-jujutsu-20261028",
    "checkedAt": "2026-12-20T08:13:05+00:00"
  },
  "collection-control/issue-sources/64.json": {
    "status": "registered: issue-64-dot-oda-onepiece-20261029",
    "checkedAt": "2026-12-19T17:38:04+00:00"
  },
  "collection-control/issue-sources/65.json": {
    "status": "registered: issue-65-dot-inoue-three-20261029",
    "checkedAt": "2026-12-20T00:15:24+00:00"
  },
  "collection-control/issue-sources/66.json": {
    "status": "registered: issue-66-dot-togashi-two-20261029",
    "checkedAt": "2026-12-19T06:42:52+00:00"
  },
  "collection-control/issue-sources/67.json": {
    "status": "registered: issue-67-dot-mizuki-two-20261029",
    "checkedAt": "2026-12-20T05:49:55+00:00"
  },
  "collection-control/issue-sources/68.json": {
    "status": "registered: issue-68-dot-fujikoa-two-20261029",
    "checkedAt": "2026-12-19T06:19:58+00:00"
  },
  "collection-control/issue-sources/69.json": {
    "status": "registered: issue-69-dot-ishinomori-three-20261029",
    "checkedAt": "2026-12-20T01:15:59+00:00"
  },
  "collection-control/issue-sources/70.json": {
    "status": "registered: issue-70-dot-fujikof-doraemon-20261029",
    "checkedAt": "2026-12-19T18:17:58+00:00"
  },
  "collection-control/issue-sources/71.json": {
    "status": "registered: issue-71-dot-tezuka-hinotori-com-20261029",
    "checkedAt": "2026-12-20T01:16:04+00:00"
  },
  "collection-control/issue-sources/73.json": {
    "status": "registered: issue-73-dot-murata-onepunch-20261030",
    "checkedAt": "2026-12-19T15:16:50+00:00"
  }
}
```

個別処理・根拠・代表Graph経路は[結果一覧](../../results/)を参照。収集候補／正式受入済み未公開／公開済みを混同しない。

## 不具合復旧

旧blockedは変更しない失敗履歴。下記の新規依頼の状態を現在の復旧進捗として確認する。

- [issue-25-utc-recovery-01](../../results/issue-25-utc-recovery-01/README.md): completed（旧 issue-25-manga23-20261019-repair1-batch-03）
- [issue-25-utc-recovery-02](../../results/issue-25-utc-recovery-02/README.md): completed（旧 issue-25-manga23-20261019-repair1-batch-01）
- [issue-25-utc-recovery-03](../../results/issue-25-utc-recovery-03/README.md): completed（旧 issue-25-manga23-20261019-repair1-batch-04）
- [issue-25-utc-recovery-04](../../results/issue-25-utc-recovery-04/README.md): completed（旧 issue-25-manga23-20261019-repair1-batch-05）
- [issue-25-utc-recovery-05](../../results/issue-25-utc-recovery-05/README.md): completed（旧 issue-25-manga23-20261019-repair1-batch-06）
- [issue-25-utc-recovery-06](../../results/issue-25-utc-recovery-06/README.md): completed（旧 issue-25-manga23-20261019-repair1-batch-07）
- [issue-25-utc-recovery-07](../../results/issue-25-utc-recovery-07/README.md): completed（旧 issue-25-manga23-20261019-repair1-batch-08）
- [issue-25-utc-recovery-08](../../results/issue-25-utc-recovery-08/README.md): completed（旧 issue-25-manga23-20261019-repair1-batch-09）
- [issue-25-utc-recovery-09](../../results/issue-25-utc-recovery-09/README.md): completed（旧 issue-25-manga23-20261019-repair1-batch-10）
