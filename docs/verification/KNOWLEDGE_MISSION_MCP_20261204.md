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
