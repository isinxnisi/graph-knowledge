# 制作室からBuffer経由でXに投稿する

制作室の「X投稿」で、公開済みYouTube動画が紐づくテーマの投稿案を生成・編集し、予約・停止・結果を管理する。PostgreSQLの `theme_x` が予約の正本。VPSの既存Xワーカーは予約時刻に動画・テーマの公開状態と停止設定を照合し、Bufferに `shareNow` と `automatic` を渡す。PC停止中も、VPSの予約と公開照合を処理する。

## 初回設定

1. [BufferのAPI設定](https://publish.buffer.com/settings/api) で個人APIキーを用意する。VPS管理者が `/opt/graph-knowledge/theme-x-buffer.env` に登録し、正式のWebを再作成して秘密設定を読み込ませる。制作室の入力欄はPlunode専用接続キー用で、2026年12月4日の正式切替時に開発PCの制作室へ保護保存した。Buffer個人APIキーはVPSに保管する。Bufferコネクタで確認した正式候補は **My organization → Plunode（X）**。Buffer組織IDは `6ad610d54961f513928cf9fa`、チャンネルIDは `6ad61152778b240e2f5821fc`。運用開始前に現在の接続先を照合する。 [Bufferの認証](https://developers.buffer.com/guides/authentication.html)
2. 正式サイトの運営者で [X投稿の接続と停止](https://plunode.net/operations/x-posts) を開き、「Bufferの投稿先を確認」を選ぶ。サーバーは個人APIキーで組織・チャンネル・Xハンドル・Bufferから返る数値のXユーザーIDを照合する。既存の予約は元のXユーザーに紐づく。別人への付替えには、未確定結果と予約を調べたうえで新しい配備判断が必要。
3. 投稿先を照合できたら、下記の正式切替手順5でBufferワーカーを起動する。制作室で正式を選び、未設定の端末ではPlunode専用キーを保存する。投稿先・予約・投稿頻度を確認し、必要に応じて自動補充を有効化する。出荷時のアカウントは停止中。正式の確認が済んだら制作室上部の「予約投稿」で対象アカウントを有効にし、全体停止を解除する。通例は1日2回。以後の投稿は制作室から管理できる。

| 秘密ファイル | 設定値 | 読むサービス |
| --- | --- | --- |
| `theme-x-buffer.env` | `PLUNODE_BUFFER_API_KEY`、`PLUNODE_BUFFER_ENVIRONMENT=production`、`PLUNODE_BUFFER_ORGANIZATION_ID`、`PLUNODE_BUFFER_CHANNEL_ID`、`PLUNODE_BUFFER_X_HANDLE=Plunode` | Web、ワーカー |
| `theme-x-studio.env` | `PLUNODE_X_STUDIO_TOKEN`、必要に応じYouTubeの読取キーとチャンネル | Web |
| `theme-x-worker.env` | `PLUNODE_X_DATABASE_URL`、`PLUNODE_YOUTUBE_API_KEY`、`PLUNODE_YOUTUBE_CHANNEL_JA`、`PLUNODE_YOUTUBE_CHANNEL_EN` | ワーカー |

### 日本語と英語を別のXアカウントで運用する

同じBuffer組織の個人APIキーと組織IDを使い、正式の `theme-x-buffer.env` に以下を設定する。従来の単一投稿先は `PLUNODE_BUFFER_DESTINATIONS` を置かず、従来のチャンネルIDとハンドルの2項目を使う。

```dotenv
PLUNODE_BUFFER_DESTINATIONS='[{"language":"ja","channelId":"6ad61152778b240e2f5821fc","handle":"Plunode"},{"language":"en","channelId":"6b12a4028541f09ecb41ab19","handle":"PlunodeOffical"}]'
```

運営画面で日本語と英語の投稿先を照合し、制作室の「X投稿」で両方のハンドルと予約を確認する。投稿時刻・上限・停止・制作室での自動補充は各アカウントで設定する。全体停止は両方に効く。日英で同じテーマと根拠を使え、重複防止は同じ投稿言語の履歴に適用する。各投稿先では同じ言語の公開動画と固定テーマ版を使う。片方の公開動画や訳文が揃っていなければ、その投稿先の候補は見送る。

VPSのファイルは管理者専用の0600。Studio用の専用キーはWindowsの保護された保存場所に保存する。正式とβは資格・DB・接続先を分離する。βの常駐ワーカーは起動制限があり、開発段階の送信は隔離DBと模擬Bufferで検証する。

## 投稿案を推敲する

テーマ行の「別案を追加」は、新しい切り口の投稿を同じテーマに追加する。既存案の文章を磨く場合は、案の「この案を推敲」で修正したい点を入力する。推敲は下書きと日時未定の採用済み案で使える。現在の本文と根拠を使い、生成結果は制作室に保存される。

「推敲前」と「推敲案」を比べ、「この推敲案を本文欄に入れる」で編集欄へ移す。加筆・調整した後、「本文を保存」で同じ投稿案を更新する。本文の手直しだけなら「本文を変更」から行える。保存済みの本文は「本文の版履歴」で開き、編集可能な案では「この版を本文欄に戻す」で復元して保存できる。推敲案は生成したPCの制作室に、確定した本文の版はVPSに保存される。

## 採用した案から予定を組む

手動で生成した案は下書きに入る。「採用」で「採用済み」に移し、同タブで日時を予約する。採用の取消は下書きに戻す。予約を解除した案は日時未定の採用済みに戻る。投稿頻度・間隔・言語・公開状態・全体と投稿先の停止は既存の送信条件に従う。送信の停止中も、下書き・採用・日時の予約ができる。

採用済み一覧の「空き枠から予定を組む」で、選択中の投稿先の日時未定の採用案を採用が古い順に割り振る。設定の投稿時刻・期間・件数・間隔と、直前・直後のテーマを確認し、既存の予約は動かさない。「○件を予約する」で表示された日時を確定し、入り切らなかった案は採用済みに残す。案の変更や枠の競合があれば予定案を取り直す。確定した日時は個別予約と同じ扱いで、あとから編集・予約解除できる。

058の追加移行では従来の予約日時を保持する。適用前に未予約だった案は下書きとして引き継ぐ。自動補充の予約と手動の採用・予約は別の操作として記録され、頻度設定の変更は自動補充の予約枠へ適用される。現在のXワーカーは同じ予約状態を読み取る。

## 予約投稿の送信を始める

制作室のX投稿上部にある「予約投稿」で、アカウントを選んで「この投稿先を有効にする」を押す。日英両方ならそれぞれ有効にし、「再開する投稿先」に意図したアカウントが出ていることを確認して「全体停止を解除」を押す。全体停止なしの状態では「この投稿先の送信を開始」で対象アカウントの送信を始める。投稿先だけ止める場合は「この投稿先を停止」、日英両方を止める場合は「全体を停止」を使う。停止中に時刻を過ぎた予約は期限切れになる。

## テーマOGPとXからの流入

- 制作室の「テーマ別動画」で対象行の「OGP」を開く。反映先と言語を選び、「ライト」または「ダーク」で実画像を確認する。「保存して反映」の後は「公開OGPを開く」で保存済み画像を確認できる。初期値はライト。
- 配色はテーマ単位で履歴に追記する。日本語・英語の各公開版に同じ配色を適用し、本文・翻訳・掲載動画・制作案件の版や審査は動かさない。画像URLは言語、提供版、配色の世代、描画版、表示内容を識別する。公開撤回や、承認済み訳文の差替えで古い表示内容を復元できない場合は、対応する古い画像URLを停止する。Xが取得済みのカードにはX側の再取得時期がある。
- 新しく保存するテーマリンク付きの投稿案は `https://plunode.net/s/<配布コード>` を使う。制作室の投稿プレビューに出る配布コードで投稿を照合できる。保存済みの投稿文、コピー、Buffer送信は同じURLを使う。YouTubeリンクと導入前の投稿は従来のURLを使う。
- GA4の「レポート」→「集客」→「トラフィック獲得」で「セッションの参照元 / メディア」を `x / social`、「セッションのキャンペーン」を `theme_share` で絞り込む。投稿別には「探索」で「セッションの手動広告コンテンツ」を追加し、制作室の配布コードと照合する。「ページパス」でテーマ別の内訳を確認できる。ここで数えるのは解析に同意した訪問で、リンクがX以外に転載された場合も同じ配布コードで集計する。
- 会員DBに `059-theme-sharing.sql` を適用してからWebを切り替える。βの適用は `node --env-file=.env.public --import tsx scripts/member-migrate.ts --theme-sharing --confirm-origin https://graph-beta.isinxnisi.com`。正式は [共通本番公開手順](PRODUCTION_RELEASE.md) を使う。

## 公開状態・利用枠・指標

- 予約時刻にだけ該当投稿をBufferへ渡す。受理されたBuffer投稿ID、Buffer側の状態、Xの公開時刻と取得できた公開URLが制作室に表示される。Bufferで送信中・承認待ち・公開失敗はそれぞれ確認できる。Bufferの作成成功は受付の記録。ワーカーの状態照会で `sent` と公開日時を確認してから「投稿済み」にする。 [投稿と予約](https://developers.buffer.com/guides/posts-and-scheduling.html)
- Buffer Freeは1チャンネル1,000 APIリクエスト／30日、同時予約10件。MCPなどの利用もBufferのAPI枠に含まれる。VPS側は全チャンネル合計で直近約30日の800リクエストを運用上限とし、Buffer応答の残枠と待機時刻にも従う。制作室にVPSの読取と作成・取消の使用量を表示する。直接X版の概算は旧方式の試行履歴に残る。 [APIの利用枠](https://developers.buffer.com/guides/api-limits.html) [同時予約枠](https://support.buffer.com/en-us/articles/how-many-posts-can-i-schedule-in-advance-Kmy2IEecqm)
- 初回指標は公開から約30時間後、次回は約7日後に対象をまとめて読み取る。Bufferの `metricsUpdatedAt` を併記する。日次更新のため観測時刻と元データの更新時刻に差がある。実際に返った指標だけを表示し、0・未取得・取得可能な指標なし・契約や権限による取得不可を分ける。クリックはBufferの指標名で表示する。 [投稿指標の取得](https://developers.buffer.com/examples/get-post-metrics.html)

## 正式切替

[共通本番公開手順](PRODUCTION_RELEASE.md)で正式監査・βの台帳・固定ソースを照合する。新しいBuffer版イメージ、追加Compose、専用ロールと秘密情報の構成は承認済みの計画で配置する。通常の公開手順で扱う既存サービスの範囲を確認し、構成追加は以下の切替手順で行う。 [検証済みの配備候補](../verification/THEME_X_BUFFER_20261204.md) [確認環境の更新契約](../design/PRODUCTION_DEPLOYMENT.md#確認環境の更新契約)

1. 正式のWebと既存Workerのbuild・image・DB migration台帳、バックアップと空き容量を確認する。既に直接X版を使っている環境では運営画面で全体を停止し、送信ワーカーを止め、予約・旧方式の送信中と結果不明・投稿済み件数を確認する。既に外部送信した可能性のある直接X投稿は、元の記録を残して手動で結果を調べる。適用前の会員DBは `pg_dump -Fc` と `pg_restore --list`、SHA-256で保全する。
2. 固定ソースのOps環境で `node --import tsx scripts/member-migrate.ts --theme-x --confirm-origin https://plunode.net` を実行する。054〜057が台帳にあればチェックサムを照合し、058を追記する。初回未配備の正式環境では054〜058を順に適用する。057の前に旧ワーカーを止める。057は既存のアカウント・予約・試行・受領を維持し、照合したチャンネルと言語を新規送信試行で検査する。送信開始前の予約は同じ予約IDでBuffer経由に移る。056のトリガーが旧ワーカー形式での新しい直接X送信試行を拒否する。
3. ワーカー専用ロールにDBのCONNECTと `theme_x` のUSAGEを付与する。通常の読取は `control,accounts,exclusions,posts,attempts,observations,buffer_targets,buffer_gate,buffer_usage`。アカウント行の予約確定ロックには `GRANT UPDATE (updated_at) ON theme_x.accounts` を付与する。ワーカーに `posts,attempts,observations,buffer_gate,buffer_usage` のUPDATE、`attempts,observations,buffer_gate,buffer_usage` のINSERT、`worker_status` のSELECT・INSERT・UPDATEを付与する。Webの既存会員ロールにも `buffer_targets,buffer_gate,buffer_usage` を含む必要な操作権限を付与する。
4. 承認済みのWeb imageを既存のWeb参照名に配置し、ワーカーimageを `THEME_X_IMAGE` に設定する。既存のComposeファイルの後ろに [X投稿の追加Compose](../../ops/theme-x.production.compose.yaml) を加える。`docker compose … --profile theme-x config --services` と `config --images` で選択を照合する。Webを更新し、正式の公開経路と未認証拒否、運営ページを確認する。既存知識Workerは切替対象外。
5. Webの運営画面で設定した各言語のBuffer投稿先を確認する。同じアカウントの旧予約が登録言語と異なる場合は要対応に残す。 `docker compose … --profile theme-x up -d --no-deps theme-x` でワーカーを起動し、`theme_x.worker_status` の正式行の更新と `problem` を調べる。制作室の送信側稼働と接続先表示を確認する。外部送信は本人が自動投稿を有効にした後の通常予約から始める。

## 停止と復旧

- VPSの運営画面で全体または個別を停止する。停止時点でBufferに渡った投稿は状態照会が続く。公開前でBufferが `deletePost` を許可する場合は制作室から取消を依頼できる。ワーカーがBufferの現在状態を読み、成功した取消の応答を確認して表示を更新する。取消送信の結果が不明な場合はBufferで対象を確認する。
- Buffer受付後は同じBuffer投稿IDで状態を追う。作成応答が失われたときは組織・チャンネル・作成時刻・本文・公開方式を照合し、候補が一意のときに紐づける。曖昧な場合は制作室から候補のBuffer投稿IDを指定して照会する。以前の直接X送信の結果不明は、旧方式として残る。
- 通信やWebが不安定な場合はComposeの `stop theme-x` でワーカーを止める。旧Webを戻すときも追加台帳・試行・Buffer投稿IDは保持する。直接Xワーカーの再起動と、外部公開の後からDBを公開前に戻す操作は重複送信を招くため、稼働切替に使わない。復旧用のBuffer対応版で台帳を読み、受付済みの結果を照合してから再開する。
- 保存した操作IDと本文の組を制作室から再送すると、既存の受領結果を返す。移行後も旧予約ID・本文・根拠・生成履歴を追跡できる。通常の確認環境と正式のDBを相互コピーする手順は設けていない。
