# テーマ制作室のX投稿

制作室の **X投稿** から生成、編集、日時変更、取消、テーマの除外・復帰、個別および全体の停止・再開、投稿結果を扱う。テーマ別動画の行と案件詳細から、該当テーマの予定・履歴へ進める。

## 初回接続

1. X Developer Consoleで、Plunodeの使用環境専用の開発者アプリを作る。ユーザー認証はOAuth 2.0の **Web App（Confidential Client）** を選ぶ。正式のCallback URLは **https://plunode.net/api/site-operations/theme-x/callback**。βのURLは **https://graph-beta.isinxnisi.com/api/site-operations/theme-x/callback**。末尾のスラッシュを付けず、アプリ設定と画面に出るURLを完全一致させる。必要なscopeは *tweet.read tweet.write users.read offline.access*。[X認可コード＋PKCE](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code)／[ユーザー認証](https://docs.x.com/fundamentals/authentication/oauth-2-0/user-access-token)
2. Consoleでクレジットと支出上限を確認する。公式掲載値は2026-12-04確認で、URL付き投稿が1リクエスト $0.200、通常投稿が $0.015。1日2投稿の30日分は作成だけで $12.00。指標・照合の読取、アカウント確認、文章生成は別に扱う。制作室の表示はXへの作成試行と指標・照合リクエストを集計する。応答不明を含む送信試行には概算額を計上し、請求額はConsoleで確認する。[X API料金](https://docs.x.com/x-api/getting-started/pricing)／[X自動化ルール](https://help.x.com/en/rules-and-policies/x-automation)
3. 正式の運営アカウントで [X投稿の接続と停止](https://plunode.net/operations/x-posts) を開く。Xで使用する本人アカウントを選び、権限を許可する。運営画面と制作室でハンドルを確認する。サーバーは **GET /2/users/me** のユーザーIDでアカウントを固定する。同じアカウントの再接続は予約を保持する。別アカウントへの切替は新規接続から行い、設定と予約を作る。
4. 制作室で環境を選び、専用キーを保存する。キーはWindowsのDPAPIで制作室の実行ユーザーに結び付ける。候補生成はアカウントの投稿言語と頻度を読み取る。最初は **下書きのみ・停止中** で、09:00／20:00 JST、日次2件、月62件、概算月 $12.40、投稿間隔180分、最大7日分を提案する。見込み額は30日で表示する。まず下書き、根拠、固定版リンク、加重文字数と上限を確認する。
5. 制作室で必要な場合は「制作室の起動中に候補を自動補充」を選ぶ。自動送信の開始は「動作」を自動投稿にして保存し、再開を選ぶ。1件ずつの承認は不要。予約はVPSが受領して枠を割り当てたものが表示される。時刻や上限を保存すると将来の予約が新設定へ割り当て直される。休止／障害中に過ぎた枠は期限切れにし、再開時は将来枠から始める。通常送信は予定時刻から最大20分まで。

## 候補と送信の責務

- PC上の制作室はYouTubeへの登録済み動画を製作案件の明示的なテーマIDで結び付ける。追加確認の対象は同じID・設定された管理チャンネルの、処理済みで public の動画。VPSのYouTube APIキーによる読取を使う。テーマ掲載の可否やYouTubeの予約・限定公開はXの公開判定に使わない。[YouTube videos.list](https://developers.google.com/youtube/data/reference/rest/v3/videos/list)
- 制作室は公開APIから本文・Story文脈・参照を含む固定版を読み、利用可能なSol／中を既存の制限付きCodex CLIから選ぶ。PCのSQLiteに生成経過と配送確認を記録する。VPSは原文抜粋・記録版・出典版の対応を確認し、受理した素材・モデル・出力・使用量を予約と保存する。
- 会員PostgreSQLの schema **theme_x** が設定・停止・予約・本文版・試行・観測の正本。PC停止中は新規生成と補充が止まり、VPSの受領済み予約・送信結果照合・24時間／7日の指標取得は継続する。候補不足は枠を空ける。表示する1件あたり反応は「いいね＋リポスト＋返信」。表示回数は管理対象の公開投稿日別で、24時間の観測許容は24〜30時間。7日は168〜192時間。取得不能とゼロを区別する。[X API指標](https://docs.x.com/x-api/fundamentals/metrics)
- 送信ワーカーは最新のYouTube公開と対象テーマ・固定版、根拠、現在の設定・除外・上限を照合し、送信開始を確定して **POST /2/tweets** に本文＋リンクを送る。送信成功は201と文字列の投稿IDで確認する。加重文字数はtwitter-textで検証する。[X API投稿](https://docs.x.com/x-api/posts/create-post)／[加重文字数](https://docs.x.com/fundamentals/counting-characters)
- 送信境界はDBで「送信中」を確定した時点。そこを越えた操作は送信結果の確認が必要。直前の編集・停止・除外・取消は同じアカウント行の排他に従う。ネットワーク断と5xx、送信リース切れは結果確認へ進む。429の待機はRetry-Afterまたはリセット時刻を使い、予約枠を過ぎた分は要対応になる。401・権限やクレジット不足はアカウントを停止する。[X API制限](https://docs.x.com/x-api/fundamentals/rate-limits)／[X APIエラー](https://docs.x.com/x-api/fundamentals/response-codes-and-errors)

## VPSでの追加構成

構成切替は[共通本番公開手順](PRODUCTION_RELEASE.md)の通常Web差し替えとは別に承認する。正式Webと新ワーカーを同じ固定SHAで封印し、適用前にβのbuild ID・SQL SHA-256、正式稼働構成・台帳・空き容量を照合する。旧ComposeとWeb image参照を保存し、会員DBの復元可能なバックアップを取る。migrationは **054-theme-x-posts.sql** と **055-theme-x-global-control.sql** を追加する。従来のワーカー・投影・YouTube設定には個別作業を行わない。

1. DB管理者が044以前を含む既存台帳を確認する。正式の会員DBへ従来のowner権限で、固定ソースから `node --import tsx scripts/member-migrate.ts --theme-x --confirm-origin https://plunode.net` を実行する。βの台帳検証ではoriginをβに変える。同じコマンドの再実行は同じchecksumを確認する。
2. ワーカー専用のログインロールにDBへのCONNECT、`theme_x`のUSAGEを設定する。全体停止設定・アカウント・資格・除外・投稿・試行・観測をSELECT、アカウント・資格・投稿・試行・観測をUPDATE、試行・観測をINSERT、`worker_status` と `api_reads` にSELECT／INSERT／UPDATEを設定する。ロールはアプリの既存DBロールやDB ownerを継承しない。既存Webの会員ロールがmigrationロールと異なる構成では `theme_x` のUSAGEと必要なテーブルのCRUDを付与する。
3. 秘密ファイルはCompose管理者だけが読める0600で置く。正式とβで値を個別に生成する。Xのaccess／refresh tokenはAES-256-GCMで暗号化した一式を会員DBに保存し、認証情報のバックアップでは暗号鍵の復旧性も別途確認する。Xの認可画面のコールバッククエリはWeb・プロキシ・監視のアクセスログから除外する。

   | ファイル | 値 | 読むサービス |
   | --- | --- | --- |
   | `theme-x-oauth.env` | `PLUNODE_X_CLIENT_ID`、`PLUNODE_X_CLIENT_SECRET`、`PLUNODE_X_ENCRYPTION_KEY`（32バイトのBase64、`openssl rand -base64 32`） | Web、Xワーカー |
   | `theme-x-studio.env` | `PLUNODE_X_STUDIO_TOKEN`（例 `openssl rand -hex 32`）、Webで未設定の場合はYouTubeの読取キーとチャンネル | Web |
   | `theme-x-worker.env` | `PLUNODE_X_DATABASE_URL`（上記専用ロール）、`PLUNODE_YOUTUBE_API_KEY`、`PLUNODE_YOUTUBE_CHANNEL_JA`、`PLUNODE_YOUTUBE_CHANNEL_EN` | Xワーカー |

4. 開発PCでDockerfileの **theme-x-ops** targetを固定ソースから作り、sourceラベル・image ID・配送物のハッシュを照合する。VPSに持ち込んだイメージの参照を管理環境の `THEME_X_IMAGE` に設定する。既存のCompose引数に [追加Compose](../../ops/theme-x.production.compose.yaml) を末尾追加し、サービス名とimage参照を `docker compose … config --services` と `config --images` で確認する。環境変数展開全体はログへ出力しない。Webを更新し、正式サイトの通常経路・運営ログイン・未認証拒否を確認した後、同じ構成の `--profile theme-x up -d --no-deps theme-x` を実行する。手順冒頭の正式構成変更の承認に、この追加構成を含める。
5. `docker compose … ps theme-x` が起動中で、`SELECT environment,checked_at,problem FROM theme_x.worker_status` の正式行が30秒程度で更新されることを確認する。制作室の送信側稼働にも反映される。新規アカウントは「下書きのみ／停止中」で確認する。外部送信は初回設定を終えた本人が自動投稿を有効化した後の通常分から開始する。開発試験で本番宛のPOSTを送らない。

βの入口は正式とは別の会員DB、`PLUNODE_X_ENVIRONMENT=beta`、専用キーを使う。既定ではX接続を無効にする。本番ワーカーの起動スクリプトはβを受け付けない。βの自動送信は隔離DBと模擬X APIで検証する。

## 停止と復旧

- PC停止時は[正式VPSのX投稿の接続と停止](https://plunode.net/operations/x-posts)を開き、全アカウントまたは個別アカウントを停止する。全体停止の解除は制作室から行う。個別の停止状態は引き継ぐ。同じDBの設定に反映される。「結果確認中」の件数は取消済み件数と別に表示する。Web障害時はVPS管理者が追加Composeを指定して `stop theme-x` で送信プロセスを停止し、Web復旧後にアカウントを停止してから調査する。
- 制作室→VPSの受領応答を失った場合は、SQLiteに保存された操作IDと内容で自動再送する。「受領の再確認が必要」からも同じIDで再確認できる。
- VPS→Xの応答を失った場合は、本人のタイムラインから送信時間帯、投稿者ID、t.coの展開先、本文を照合する。候補がなくても「結果確認中」に残す。Xで対象投稿を確認できれば、制作室で投稿IDを入力して同じ条件で照合する。送信ジョブを再作成する前に、X上の実結果を調べる。
- トークン更新開始は先にDBに記録する。応答消失やプロセス停止で新しいトークン一式を保存できなければ、元の更新トークンを再使用せず、同じXアカウントで再接続する。暗号鍵を紛失した場合も再接続が必要。
- 構成復旧ではワーカーを止め、旧Composeと旧Web imageへ戻す。追加schemaと送信履歴は保持し、Xへ送信済みの状態を古いDBへ巻き戻さない。緊急復旧などでDBを戻す必要が生じた場合は、再開前にX上の結果と送信試行を照合する。再起動時の送信リース切れは照合へ移る。VPSの停止・再開、Webのbuild、正式とβのmigration checksum、未確定の送信IDを記録する。
