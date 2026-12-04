# 資料収集MCPの固定テーマ版と配送確認

## 12月4日18時台の失敗

[収集の通常Chat](https://chatgpt.com/c/6b09e5b8-776c-83e8-a9a7-c71f4d5948c3)では、本番のclaimとNASAの資料取得が成功した。Chatの報告によると、約13万文字の応答は `structuredContent.text` のJSON文字列として見え、展開後の `result.result.lease.snapshot` から固定テーマ版を取得できなかった。受付0件で、失敗記録の状態は `waiting` だった。

サーバーでは初回claimと再開で、従来のJSON文字列を展開した後のleaseの位置が異なっていた。修正 `3c4a10d3` は、両方で `runId`、`themePin`、`packageIdentity`、`lease`、`snapshot` をMCPの構造化応答の直下に置く。既存クライアントのJSON文字列も従来どおり取得できる。[現行の応答と配送契約](../runbooks/KNOWLEDGE_CHATGPT_SCHEDULE.md#mcp応答)

## βの受付

3200とHTTPS βのbuildは `iBICjlz1x3ZOkkiOeuT6k`。通常Chatは既存のWebb計画をclaimし、固定テーマ `u3:fbaa9ee12f288cfa:theme` の第13版を取得した。NASA・ESAの一次資料2件を観測し、太陽電池アレイの展開について1項目を配送した。最初の配送は `MISSION_TARGET_CHANGED` で止まり、受付前であることを確認した。同じrunの `snapshot.entities` から参照Entityの版を指定して再送し、18:47 JSTの受付に至った。

- runId `7360f223-b61a-4c38-b483-f612602f9212`
- receipt `2382132b-5df6-418d-8aa4-7d0df1a186ab`。通常Chatの応答と、台帳の `delivered`、1項目、テーマ第13版の指定が一致した。受付後の通常処理で項目は `published` になった。
- 収集計画は第6版・有効を維持した。定期実行の設定変更はない。[βの確認会話](https://chatgpt.com/c/6aef440d-ceac-83ee-b59b-163349281c60)

旧MCPのSSE・現MCPのJSON、約13万文字の固定断面、再開・配送の回復・対象なし・エラーを検証した。隔離DBで再送による受付の重複防止、運営登録・訳文のAI送信0件、一般投稿のAI審査を確認した。

## 正式切替と配送

稼働中の `6bb205fc` に今回のMCP変更だけを適用した候補 `5f785040` を、共通公開手順でWebに反映した。正式buildは `lnOgwBu8ZD40sKkeEVodz`。DB移行は0件。会員54・知識14の台帳、環境設定の指紋、知識3 Workerのイメージを切替前後で照合した。正式HTTPSのTOP、データセット、公開世代、検索2ページ、MCPの認証応答を確認した。切替記録はVPSの `/root/plunode-release-5f78504088b7-ef42ef4ea33e4dbc8bd9c68a211a94d1` に保持した。

19:06 JST、既存の通常Chatで本番のWebb計画を1回実行した。再試行待ちだったrun `a70036f5-2e71-48d7-a62c-d722123d91bf` の固定テーマ `theme:915ba2bce69de60302801bf691e77ff06beb6a43cb56c0d1` 第63版と配送IDを構造化応答から取得した。NASAのWebbアンテナに関する一次資料1件を観測し、1項目を配送した。受付は `7c03e3b7-a0e7-41c2-b820-794631c9324e`。受付時は `queued` で、後から正式の運営台帳で「反映済み」「知識へ反映しました」を確認した。定期実行の設定・計画・配送制約は維持した。[本番の確認会話](https://chatgpt.com/c/6b09e5b8-776c-83e8-a9a7-c71f4d5948c3) ／ [正式の収集台帳](https://plunode.net/operations#collection)
