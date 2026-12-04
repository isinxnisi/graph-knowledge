# 制作室のBuffer投稿と正式配備候補

2026年12月4日 JST。調査基準と作業開始時のmainは `b11c34b043a57a49ec2e0c28dd7c14dddd0f234c`。今回の実装ソースは `2420a030546e2c4be987661a1ef138a5e9187add`。直接X API版の `b39b5896bbb7513b96d0e6c9bb3034811fbc207d` は配備前の履歴として保管した。 [直接X版の検証記録](THEME_X_POSTING_20261204.md)

## 実装とデータの引継ぎ

- 制作室の見どころ抽出、固定版の本文・根拠、投稿案の生成、動画とテーマの公開再確認、予約・編集・停止・取消・除外、投稿間隔と重複防止を継続。PC停止中も、VPSのPostgreSQLとワーカーが予約と結果照合を進める。
- BufferのGraphQL `createPost` を予約時刻に `shareNow`／`automatic` で呼ぶ。受付と公開を別々に保存し、公開はBuffer投稿IDで照合する。作成の結果が不明なら組織・チャンネル・時刻・本文・公開方式を照合し、曖昧なら確認中に置く。取消はBufferの公開段階と `allowedActions` に従う。 [Bufferの投稿と予約](https://developers.buffer.com/guides/posts-and-scheduling.html)
- 054・055はそのまま、056を追加。未送信の予約IDと保存済み操作の受領結果を維持し、直接Xで投稿済み・送信中・結果不明の履歴には元の方式・識別子・費用概算を残す。旧ワーカーからの新規直接送信試行は056で拒否する。
- 低頻度の結果照会、指標のまとめ取得、VPSの800リクエスト運用枠とBuffer応答による待機を実装。指標はBufferが返した値・元データ更新日時を表示し、未取得、利用不可、非対応、0を区別する。初回は公開から約30時間後で、日次更新の遅延を含む。 [利用枠](https://developers.buffer.com/guides/api-limits.html) [指標の契約](https://developers.buffer.com/examples/get-post-metrics.html)

## 検証

- 隔離PostgreSQLとHTTPの模擬Bufferで9件、既存のテーマ掲載7件が成功。正式候補ソースでも同じ16件が成功。追加migration、受領再送、送信先・環境の照合、受付と公開、作成応答消失・リース切れ、取消との競合、GraphQLエラーと利用枠、指標の0・非対応・権限エラーを確認した。
- Windowsの制作室4件とYouTube公開管理31件、Edgeの1440pxと390pxでの操作試験が成功。制作室を既存の起動タスクで再起動し、3269の画面、Buffer表示と投稿管理APIを確認した。
- Bufferの接続一覧では **My organization → Plunode（X）** が接続中。個人APIキーでのサーバー認証、実際の投稿と指標は初回設定後に確認する。試験から実Xへの送信は0件。

## βと正式の配備状態

3200とHTTPS βは build `-b6Tr3QL6ORgUCsH4YR-2`。会員台帳57件。054・055のチェックサムは移行前と一致し、056は再実行でも台帳が増えなかった。適用前のDBダンプは復元リストとSHA-256を確認し、以前のWeb buildとともに保管した。βのアカウント・投稿・試行・Buffer投稿先は各0件。公開データ、公開テーマ7件、制作室用認証、別環境と未認証の拒否、加重文字数280、コールバックの404を確認した。

| 追加migration | βのチェックサム |
| --- | --- |
| `054-theme-x-posts.sql` | `4c2ff28267ba62fcde14b7f8aeef743d7fd23e5d3fe47f34ba16354dfb716caf` |
| `055-theme-x-global-control.sql` | `c7cafa9fca4b3888d9a15ecaee289e39d3d159ff2e8e34da914facd660461df7` |
| `056-theme-x-buffer.sql` | `b7e74d53cb5c4a2a29640927fdfc1fb79ab6889277ad3086256f0f88780a5f12` |

正式HTTPSの稼働buildは `DLle0eUVtNw_sRqhAAQ_G`。正式監査の基準ソースは `6bb205fc5b4fb07e773d290e4b7672be8467da55`、会員台帳54件・知識台帳14件。今回の正式候補は `codex/x-buffer-production` の `160dc2bbeca6349117d6a2d0bde25a83c5694869`。正式基準との差分はX投稿の23ファイル。mainと候補のX投稿API、Worker、054〜056のSQL、追加Compose、依存lockの一致を確認した。

| 配備候補 | 候補イメージと確認 |
| --- | --- |
| Web | `plunode-theme-buffer-web:160dc2bbeca6` ／ build `1J8EQozJYDX_umE2vnBco` ／ `sha256:ba4a8c05f51f4683e307df0b4b59499132bb933fe09f3e5c94a0fb3bedd9cea9`。型検査と正式構成の隔離認証境界を確認。 |
| Buffer Worker | `plunode-theme-buffer-ops:160dc2bbeca6` ／ `sha256:49ddcba6f03db12ca63ee30facd70d2f529ab1a6a3d18aefd3a2aeea2db5278f`。隔離DB、専用ロール、読取専用コンテナでハートビートを確認。 |
| 会員DB移行用 | `plunode-theme-buffer-member-ops:160dc2bbeca6` ／ `sha256:f46e5cacd507673c8ee64646514226df15668f6f8a7bf075512dd24742a18e4f`。正式相当の名前で構成した隔離DBで適用と再実行を確認。 |

追加Composeのサービスとイメージ参照を確認し、固定ソース・3イメージ・SQL・試験証跡を開発PCの `.local/theme-x-buffer-formal-20261204.6QQ2nAHf/` に保管した。アーカイブ内のイメージIDと固定ソースラベルを照合し、`RELEASE-SHA256SUMS` 自体のSHA-256は `3849264fc47d6a095f788f5f4300f208d475dbf94d928e4d9db84c635712a22a`。追加Compose・ロール・秘密設定を伴うため、この資材は承認用の候補。

正式切替は承認済み。切替時に現行の正式監査と台帳を再照合し、Web、会員DBの054〜056のうち未適用分、Buffer専用環境設定、専用ロール、追加ワーカーを対象にする。本人はBuffer個人APIキーを用意し、VPSで登録した後に運営画面で投稿先を確認し、制作室から再開する。 [初回設定・配備・復旧手順](../runbooks/THEME_X_POSTING.md)

## 正式切替の事前確認

2026年12月4日 JST。承認済み候補をVPSの管理者作業用の非公開領域に転送した。転送先で全ファイルのチェックサムと封印を照合した。正式HTTPSの既存build、公開世代、検索ページは共通公開手順の確認が成功。転送後の空きは約4.7 GiBだった。SSH接続は成功し、sudoは対話認証を要求した。管理者認証後に稼働構成・DB台帳・送信中の有無とバックアップ／イメージ展開の容量を照合して切り替える。正式Web・DB・ワーカーの切替は未実施。

## 正式切替の完了

2026年12月4日 20:51 JST。正式の資料収集MCPが先に `5f78504088b767634d14ff8cedd2fa4e7fd8d594`／build `lnOgwBu8ZD40sKkeEVodz` へ切り替わったため、その稼働ソースにBufferの23ファイルを同じ差分で適用した。固定候補 `7d0ebda9bf87c37be62135cb4eed24eff6bd6917` のBuffer・動画掲載・資料収集MCPの隔離31試験、Webの型検査込みビルド、Composeの許容差分の試験が成功した。

配備直前の監査でX専用スキーマ・ワーカーが存在しないことを確認した。会員DBのダンプと復元リスト、チェックサムを保全して054〜056を適用した。正式は build `ykaqyE2DIDhkNxwXMAGQK`、会員57件、知識14件。知識3 Workerのイメージ、既存の環境ハッシュを前後で照合した。正式HTTPSで公開検索・出典付き固定版、資料収集MCPの未認証拒否、X投稿の未認証と別環境の拒否を確認した。制作室に正式接続キーを保護保存し、正式の全体停止、接続先未設定、アカウント0件を読み取った。YouTube読取設定とBufferワーカー専用DBロールの接続を確認した。

VPSの保全先は `/root/plunode-buffer-7d0ebda9bf87-2654a400e7e9`。切替資材の封印は `2654a400e7e92ac70a02d634754a94a3a5d15b3a5d0d15ac516955cb8ca6ac9c`。旧候補と今回のVPS搬送用コピーを整理し、空きは約2.1 GiB。開発PCの3200とHTTPS βは直近の資料収集MCPも含む build `iBICjlz1x3ZOkkiOeuT6k`。Buffer個人APIキーの登録、実Bufferへの認証と投稿先確認、ワーカー起動、自動投稿の有効化は残る。切替・検証から実Xへの投稿は0件。

## 正式Buffer接続とワーカー起動

2026年12月4日 21:04 JST。本人がVPS端末に入力したBuffer個人APIキーを正式の秘密設定に保存した。実Bufferの認証付き読み取りで組織ID・チャンネルID・数値形式のX ID・接続状態と投稿権限を照合し、My organization／@Plunodeを正式の投稿先として登録した。Webは同じ build `ykaqyE2DIDhkNxwXMAGQK` で秘密設定を読み直し、VPSの専用ワーカーを起動した。

制作室から正式に接続し、投稿先の確認、ワーカーの直近ハートビート、全体と個別の停止、下書きモード、予約0件を確認した。正式HTTPSの公開経路も確認した。既存Web・知識3 Workerのイメージ、会員57件・知識14件の台帳を照合した。今回の接続確認によるXへの投稿は0件。残りは本人が制作室で自動投稿を有効にして初回予約を作り、その通常投稿後に確認できる指標を照合すること。

## 日本語と英語の投稿先を分離

2026年12月4日 JST。日本語は `@Plunode`、英語は `@PlunodeOffical`。同じBuffer組織と個人APIキーを使い、設定されたチャンネル・Xアカウント・言語を照合して登録する。制作室で投稿先を切り替えると、各アカウントの次回予約・頻度・自動補充・停止・履歴が切り替わる。全体停止は両方に適用する。

各投稿先で同じ言語の公開動画と固定テーマ版を確認する。日英の同じテーマ・根拠は両言語で使える。同じ言語内の重複、別アカウントへの送信、異なる言語の予約・送信試行は拒否する。057は054〜056・既存の対象・本文・予約・受領・履歴を引き継ぐ。

- 隔離PostgreSQLと模擬Bufferで、既存056からの移行、日英2件への送信照合、個別停止、同一時刻の予約、同言語の重複拒否、応答消失後の照合を確認した。日常側18件、正式候補の資料収集MCP込み33件が成功。
- 制作室とYouTubeのPython試験37件、Edgeの1440px・390pxで投稿先切替、頻度と自動補充の分離、本文編集・停止・取消を確認した。画面も目視確認した。
- 制作室3269を既存の起動タスクで再起動した。3200とHTTPS βは build `SVQY1q6I7zIUn0ryFPB-O`。会員台帳58件。βの専用認証と別環境・未認証拒否、公開データ・公開テーマを確認した。

正式候補は現行の正式ソース `7d0ebda9bf87c37be62135cb4eed24eff6bd6917` に日英変更だけを適用した `589af11dd2af6d3a9fcd96d5d979939076330139`。Web build は `c-H1IfCfo0e8zxU8WLUFQ`、ワーカーも同じソース。正式相当の隔離Webで接続済み2アカウント、選んだ言語だけの予約、停止状態、認証を確認した。2チャンネル設定でワーカーを隔離起動し、ハートビートと外部送信試行0件を確認した。

候補、追加SQL、β証跡、日英の接続設定を `.local/theme-x-buffer-dual-formal-20261204.uGHTEpwu/` に保持した。封印は `981b3ec3fc0367c679786df2e072993c130e96fdc9e019429834b24407ebfd08`。正式VPSは従来の build `ykaqyE2DIDhkNxwXMAGQK` で全体停止中、予約0件。VPSの空きは約2.1 GiB。正式切替の承認後に、会員DB保存とイメージ展開に必要な容量を再照合する。同じ個人APIキーを使って英語チャンネルを照合してから運用を始める。今回の検証による実X送信は0件。

## VPSの容量整理完了・日英版は正式未反映

2026年12月4日 JST。反映許可、正式候補の転送とSHA-256照合は完了した。VPS管理者認証後に切替が始まる。正式HTTPSの現行buildは `ykaqyE2DIDhkNxwXMAGQK`。正式TOP、データセット、公開世代と検索2ページを再確認した。3200とHTTPS βのbuildは `SVQY1q6I7zIUn0ryFPB-O`。

VPSのルート領域は空き **1.7 GiB → 15.5 GiB**、使用率 **100%表示 → 92%**。旧配備用イメージの重複5組をSHA-256と属性で照合し、パスと内容を保ったまま同じファイルにまとめた。過去の配送用アーカイブ21件（12,264,239,811 bytes）はVPS外の `F:/PlunodeBackup/vps-release-archives-20261204` に保管し、SHA-256が一致したVPS側の配送コピーを整理した。配備状態の記録とDBダンプは復旧資材として保全した。

Fドライブの保管先に `recovery-manifest.json` と `extra-tar-manifest.json` がある。必要時は各レコードの `recoveryPath` から元の `vpsPath` へ戻し、`mode` と `sha256` を照合する。適用記録の `*.applied.jsonl` と重複整理の `merged.log` も同じ場所に保管した。今後の配送用コピーの片付けと容量確認は共通本番公開手順に記録した。

## 日英版の正式反映・両アカウント接続確認まで完了

2026年12月4日 22:42 JST。正式WebとBuffer投稿ワーカーを `589af11dd2af6d3a9fcd96d5d979939076330139` へ切り替えた。正式 build は `c-H1IfCfo0e8zxU8WLUFQ`。会員DBの057（SHA-256 `a9f078336d98af4331a7fc83a87a6c8990f1b0de4da4346df3bc507ac44ab8cf`）を適用し、台帳は会員58件・知識14件。知識3 Workerと既存の環境設定を切替前後で照合した。

既存のBuffer個人APIキーでMy organizationの日本語 `@Plunode` と英語 `@PlunodeOffical` の接続を読み取った。制作室から各投稿先を選び、表示されたチャンネル、Buffer接続済み、ワーカーのハートビート、全体停止・個別停止・下書きモードを確認した。予約と外部投稿要求は0件。正式HTTPSでTOP・データセット・公開世代・検索2ページとbuildを照合した。3200とHTTPS βは従来の日英版 build `SVQY1q6I7zIUn0ryFPB-O`。

移行前の正式会員DBダンプは829,475,136 bytes（約791 MiB）。復元リスト・SHA-256と正式切替の記録は `/root/plunode-buffer-dual-589af11dd2af-fc80fcbc` に保管。正式反映後のVPS空きは約14.9 GiB。別途 `/opt/graph-knowledge/backups` の内訳は約20.6 GiBで、うちDBダンプ42ファイルが約11.2 GiBだった。

運用開始は制作室の「X投稿」で、利用する投稿先の動作を「自動投稿」に設定し、個別の「再開」と「全体停止を解除」を使う。実投稿後の指標の取得範囲は実運用時に確認する。

## 投稿案の受領不整合を正式で修正

2026年12月4日 JST。制作室で生成された `theme-x-v2` の記録を正式Webが旧形式の受領条件で拒否していた。生成記録の実際の推論レベルを表示し、生成済みコマンドの再送を追加した。新旧の受領条件を隔離PostgreSQL・模擬Bufferで検証し、制作室と3200／HTTPS β（build `ShPX4XTtQkISaeQ7upTkm`）へ反映した。

23:53 JSTに正式Webを `b3e68ae1e35c0e9264dd5a89515ad0e52edfff9b`／build `_hrdqNzsmc72VyFusrYEF` へ切り替えた。会員台帳58・知識台帳14、DB移行0件。Buffer専用ワーカーと既存の知識3 Workerの継続、正式HTTPSのTOP・データセット・検索2ページを確認した。対応の監査記録は `/root/plunode-x-receipt-b3e68ae1e35c-ac96da0e` に保管した。

23:26に生成済みだった「ツタンカーメン王墓の発見が世界のニュースになるまで」を、保存済みコマンドと同じ操作IDで再送した。制作室から新しい下書きを読み戻し、元の本文・根拠・GPT-6.2-Sol／高の生成記録と一致した。全体停止と日本語投稿先の下書きモードを確認し、予約0件、Bufferへの投稿要求0件だった。
