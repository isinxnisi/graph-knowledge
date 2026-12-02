2026年12月3日 容量モニターの更新時にCodex CLIの起動先が空になる不具合を修正。操作時にWSLの実行ファイルを確認し、一時的な接続障害では起動先の照会を再試行する。 [容量モニターの使い方](runbooks/DEV_STORAGE.md#容量レポートを開く)

2026年12月3日 容量モニターのAI整理案を、項目別のターミナル相談と条件付き再調査に対応。制作室の案件全体とRemotion webpackキャッシュの容量を別表示し、未採用・採用予定・制作中・過去版も保護する。 [容量モニターの使い方](runbooks/DEV_STORAGE.md#容量レポートを開く)

2026年12月3日 容量モニターのAI依頼を、ボタンだけで読み取り調査が始まる方式に変更。計測値をもとに調査し、対象・容量・根拠・次の操作を画面に表示する。同じ整理案をCodexに引き継いで、具体的な削除対象を確認できる。 [容量モニターの使い方](runbooks/DEV_STORAGE.md#容量レポートを開く)

2026年12月3日 容量モニターに配送用tarの照合と整理を追加。復旧資材と格納ファイルの内容が一致する配送用tarを表示し、画面で確認した一覧を共通ロック内で再照合して整理できる。Ubuntu内で整理した容量とCドライブの変化をそれぞれ表示する。 [容量モニターの使い方](runbooks/DEV_STORAGE.md#容量レポートを開く)

2026年12月3日 開発PCの容量モニターに100 GBの目標、機械で行うキャッシュ整理、Codexへの調査依頼、画面からの再計測を追加。週次整理に作業ロックで止まったときの再試行を追加し、配備イメージは照合後に復旧アーカイブを確定するよう変更した。 [容量モニターの使い方](runbooks/DEV_STORAGE.md#容量レポートを開く)

2026年12月3日 開発PCの容量レポートを原因確認向けに更新。Ubuntu 165.5 GiBを領域全体から集計し、約135 GiBを占める5か所と子ディレクトリを上段に表示。11月10日の圧縮直後からVHDX 2本が約122 GiB増え、Cの空きは107.7→13.3 GiB。Dockerはイメージの専有容量も参照先別に確認できる。 [実測と容量レポート](runbooks/DEV_STORAGE.md#2026-12-03の再調査)

2026年12月3日 開発PCの容量をスタートメニューの **Plunode Storage Monitor** から確認できるようにした。日次の容量計測と前回比、上位項目、整理候補をPC内の画面に表示。初回計測のCドライブの空きは13.3 GiB、UbuntuのVHDXは174.3 GiB、Docker DesktopのデータVHDXは110.1 GiB。既存の週次整理で検出するNext.jsキャッシュは5か所・約2.8 GiB。 [容量レポートの使い方](runbooks/DEV_STORAGE.md#容量レポートを開く)

2026年12月2日 YouTube公開管理で残っていた予約確認の警告を日英18件で解消。最新照合で確認した内訳は予約済み12件・公開済み6件。予約の送信後は読み取りで再確認し、応答が途中で失われても同じ更新を再送しない。関連34試験と日英の画面を確認した。

2026年12月2日 YouTube公開管理のプロンプト履歴を制作室に反映し、実画面まで確認。実行日時・指示全文・結果を日英別に保存し、前回または選んだ回の指示と動画の形式を戻せる。隔離環境で予定案作成、再読み込み後の復元、履歴の追加表示、日英の分離を確認した。 [制作室の使い方](../prototypes/theme-video/studio/README.md#youtubeの公開管理)

2026年12月2日 分類ツールの本番App更新失敗は原因箇所の観測・スキーマ修正・正式反映・既存Appの更新と通常Chat分類取得まで完了｜残りは別途の制作・独立見直し予定への分類文言の追記とWebbの版競合｜正式Web・知識3 Workerは `6bb205fc`／build `DLle0eUVtNw_sRqhAAQ_G`、DB台帳と公開46件は切替前後で一致。 [正式反映と通常Chatでの確認](verification/THEME_CLASSIFICATION_20261202.md#正式反映と通常chatでの確認)

2026年12月2日 本番Appの更新失敗は、実要求の認証・JSON-RPC一覧51操作の正常返却まで確認し、公開スキーマの互換性修正をβで検証し正式候補を封印｜残りは正式切替の承認・反映、既存Appの取り込みと通常Chat分類取得｜予定指示は現行のまま。 [再操作での本番観測](verification/THEME_CLASSIFICATION_20261202.md#再操作での本番観測)

2026年12月2日 分類ツールの本番App更新失敗は、正式配備と同じ資材での一覧・スキーマ差分の確認、診断の隔離試験と3200／HTTPS β反映まで完了｜残りはVPS認証後の本番ログ照合、原因別修正、既存Appの取り込み・通常Chatの分類取得｜公開サイトの分類は適用済み、予定指示は未変更。 [本番Appの切り分け](verification/THEME_CLASSIFICATION_20261202.md#本番appのツール更新失敗の切り分け)

2026年12月2日 テーマ分類は正式の保留33件を追調査し、32テーマ35版の付与と再実行・公開不変の確認まで完了｜残りはWebbの版競合1件、通常Chat本番Appのツール再取得と既存2予定への追記｜正式公開45件のうち44件に分類済み。 [正式の追調査と通常Chatの適用状況](verification/THEME_CLASSIFICATION_20261202.md#正式の保留33件の追調査)

2026年12月2日 テーマ分類はVPSの容量整理・正式公開・既存テーマへの初回付与・正式HTTPSの確認まで完了｜残りは保留33公開テーマの版と登録受付の整理、通常ChatのApp定義と予定指示の確認｜全体は正式の初回適用まで完了。旧配備資材17ファイルをハッシュ照合して約6.8 GiB回収し、VPSの空き約7.0 GiBを確認。正式build `WByNn6L2Sj69hjP8KHt2x`、会員54／知識14。公開45件中12件に付与、再実行の書込み0件。内容・公開日時・新着順とPC・スマホの検索を確認。 [正式受入と容量整理](verification/THEME_CLASSIFICATION_20261202.md#正式公開とvps容量の整理)

2026年12月2日 テーマ分類は設計・制作と独立見直し・検索への実装、3200／HTTPS βの実データ適用とPC・スマホ確認まで完了｜残りは正式公開の承認、正式の付与試行・反映、既存Chatのツール定義と指示の確認｜全体は正式の代表確認まで。βは公開7件中5件へ付与、2件保留。再実行の書き込み0件、公開日時・本文・並び順の一致を確認。正式45件の初期案と追加014の公開候補を固定。 [受入記録](verification/THEME_CLASSIFICATION_20261202.md)

2026年12月1日 非公開・未予約のYouTube動画をテーマ掲載の候補に追加し、正式反映と実画面確認まで完了。実装 `89c45dd2`、3200／HTTPS β build `ggzIwjDWe-0VAl1H-jrOy`、正式Web `97a16299`／build `tUf6uA_PRJagOHW5iahyr`。Webの掲載処理3ファイルを更新し、会員54・知識13のmigration台帳と既存Workerのイメージを切り替え前後で照合した。正式の制作室で『ゴジラ』第18版に非公開・未予約の日本語動画を選んでプレビューできた。プレビューの表示結果と保存済み掲載の世代を確認した。共通公開コマンドは開始時のVPS認証からビルド、転送、正式切替、HTTPS確認まで続けて完了。[共通本番公開手順](runbooks/PRODUCTION_RELEASE.md)

2026年12月1日 テーマ内の関連アイテムに購入地域の切り替えを正式反映。実装 `cfeb2213`、3200／HTTPS β build `UIfbqNFttj_mfQsHfPXCy`。正式Web `6b7f311a`／build `filBEaKIDqstR6DBzs6Ut`。稼働版 `c741ed63` に対象のUIを重ね、Webのみを更新した。DB migration 0本。正式の英語版『PLUTO』を320px・390pxで表示し、日本・米国・英国・豪州の切り替え、購入先がない地域での表示、詳細へ移動したときの購入地域の引き継ぎを確認した。正式HTTPSのTOP・公開世代・検索2ページも確認済み。復旧記録はVPSの `/opt/graph-knowledge/backups/release-6b7f311ad261-cc3ab410358f4565`。

2026年12月1日 YouTube公開予約中の動画のテーマ掲載を正式反映。実装 `4a88898c`、3200／HTTPS β build `UIfbqNFttj_mfQsHfPXCy`、正式Web `c741ed63`／build `SqzAFHu2bR-nHN_Pa1rZf`。稼働版 `8acae743` へ今回のWeb変更だけを適用し、DB migration 0本、会員54・知識13。実際の予約動画の日時と候補選択を正式接続の制作室で確認し、正式テーマのプレビューでは再生対象から外れることを確認した。保存からYouTube公開後の表示は隔離DBで検証。正式HTTPSのTOP・公開世代・検索2ページも確認済み。復旧記録はVPSの `/opt/graph-knowledge/backups/release-c741ed634112-ae20c3307b5abbf2`。[制作室の手順](../prototypes/theme-video/studio/README.md#公開予約中の動画をテーマに掲載する)

2026年12月1日 既存商品の画像付き再登録を正式反映。main `af18987d` と回帰試験の調整 `d81db5d6`、3200／HTTPS β build `3PoLc-1yKoudjWqtFIFS9`。正式は商品管理APIの変更を稼働版に重ねたWeb `8acae743`／build `Ct2QNuRJXsR6javfh0W7n`。DB migration 0本、会員54・知識13。関連25試験とローカル登録の模擬応答を確認し、正式接続で失敗済みの下書きを再実行して別テーマの「公開待ち」に保存し、一覧と添付画像を確認した。復旧記録はVPSの `/opt/graph-knowledge/backups/release-8acae743e06d-cbc6f3cd63fc4afb`。[商品管理の手順](runbooks/PRODUCT_MANAGEMENT.md)

2026年12月1日 テーマからの商品削除を正式反映。mainの実装 `b0b05f06`、3200／HTTPS β build `ppPezZU4NBFMUr0hVusM6`。正式の稼働版 `cfa6d2c7` に削除機能だけを重ね、Webと既存3 Workerを `d5e46628`／Web build `Bm3gE8V171-9EVq9LwnJa` へ切り替えた。会員DBの053だけを適用し、台帳は会員54・知識13。正式HTTPSのTOP・公開世代・検索2ページと、開発PCの商品管理で正式接続した公開待ち／公開済みの削除表示・確認のキャンセルを実測。削除・再登録は隔離DBで確認した。会員DBバックアップと復旧記録はVPSの `/opt/graph-knowledge/backups/release-d5e46628fdd1-a97133a09f9265bf`。 [商品管理の手順](runbooks/PRODUCT_MANAGEMENT.md)

2026年11月30日 商品登録の短縮リンク照合と再実行を正式反映。正式Web `e2cd1ae3`（build `hpsuB6IHKTj_XHy5YzQOD`）、正式KG管理 `d6a7e190`（build `stl2YIHHm5ntVRIXOUkTu`）、開発PC・3200／HTTPS βは `2455877d`（β build `V0WW5cE7247ZaA3ONBq75`）。正式の商品APIで `link.amazon/B05DMCEjn` から米国ASIN `B0CXS8CRJJ` を200で取得し、TOP・検索2ページと管理画面のAccess保護も確認。会員53・知識13の台帳を照合し、WebとKG管理のimageだけを切り替えた。復旧記録は正式VPSの `/opt/graph-knowledge/backups/release-e2cd1ae38dff-f7d1adb9d0ead27d` と同じ公開候補の `admin-release`。[商品管理の運用手順](runbooks/PRODUCT_MANAGEMENT.md)

2026年11月30日 TOP・テーマ検索の対応①を正式に配備｜新着12件、縮小画像、検索の追加取得を正式HTTPSで確認｜対応②は次工程。正式Web `8d6ef49c`／build `WtW51I-0TsOOJ89DmnsX8`。商品管理の既配備版 `895b3b98` を起点に、Webだけを切り替えた。公開33テーマから新着12件、紹介15件、新着・紹介の初期HTMLに縮小画像を確認し、検索12件・追加後24件と制作室向け初回公開日時の取得を照合した。追加SQL 0件。3200・HTTPS βは `d488181b`／build `N1RuC6w3YYBA8xv5RyykS`。回帰22件、配備計画7件、両種の型検査込みbuild成功。復帰記録は `/opt/graph-knowledge/backups/release-8d6ef49c56dd-f2199e8937c9e731`。

2026年11月30日 TOPとテーマ検索の改善・実画面確認まで完了｜今回の反映先は3200とHTTPS β。Web `4175be7f`／build `hxthh0X0m9Xt8IFfGaPv-`。PCの紹介を6件、スマホは従来の3件から展開する。新着は表紙付きで広幅2列、テーマ検索は初回12件と追加表示。管理画像は既存の縮小版を使う。βの実データ7件の縮小画像とAPIを確認し、Edgeの隔離表示で紹介15件・検索25件を使って1440pxと390pxの開閉、ページ追加、再絞り込みを検証した。関連33テスト、対象lint、型検査込みbuild成功。

2026年11月29日 制作室のテーマ別一覧・正式Webの読み取り更新まで完了｜公開日時順と手動工程の操作を実環境で確認｜全体は制作室への反映まで。制作室 `d6517b1b`。公開が古い順で開き、ワンクリックで反転する。工程1〜3は手動保存し、ラジオで絞り込み、一括解除できる。3200・HTTPS βは `9723641f`／build `KjH1kiSjRyrB-gZ-yZGMT` で公開7テーマ、正式は `ed85361e`／build `PqGMVNUXYCRi-55rHJIYM` で公開32テーマの初回公開日時を確認した。正式の切替はWebのみ、追加SQL 0件。復帰用の記録は `/opt/graph-knowledge/backups/release-ed85361e721b-2079d1d97b6f7a61`。制作室の実データで昇順・降順、条件の解除と390px幅を確認し、工程チェックの保存は隔離データで検証した。

2026年11月29日 テーマ動画④dの正式配備・掲載接続・日英プレビューまで完了｜最初の正式掲載は運営者の確定時に実施｜全体は④まで。正式 `fab9ec37`／build `ULPTPcHCIUCrP2vY8Tk3l`。主要なHTTPS経路と、制作室から『PLUTO』公開第23版の日英プレビューを確認。プレビュー前後で公開版の掲載設定は同一。再起動後の制作室で既存24案件と動画を開け、βの掲載読み取りも復旧。[正式配備と掲載接続の記録](design/THEME_VIDEO_PUBLICATION_PLAN_20261128.md#2026年11月29日の正式配備) ／ [容量管理とFドライブ退避の設計](design/THEME_VIDEO_STORAGE.md)。

2026年11月28日 公開資料画像の正式配備・ガイド第28版・通常Chatの実画像視認・両予定の更新まで完了｜残りは定期制作で実際に採用された最初の画像の配置確認｜全体は正式での初回採用確認まで。正式Webと既存4 Workerは `25e437f4`／build `lXyj2xEDxQLznY8NE1xOO`、追加SQL 0件。正式アプリの新定義・DARTの観測PNG・制作00分と独立見直し30分の指示を読戻し。[正式配備と確認の記録](runbooks/THEME_SOURCE_IMAGE_INTAKE.md#2026年11月28日の正式配備)。

2026年11月28日 公開資料画像の通常Chat取り込み・日英の年表と詳細のHTTPS β確認まで完了｜残りは正式Web配備と正式アプリ・予定文の更新｜全体は正式の初回採用確認まで。β Web 81e028b2／build e3oCxkwPl690faJmAgffQ。DARTのNASA観測画像を通常Chatで視認し、来歴付き登録・再送・HTML取得失敗・非公開第2版の読戻しと日英表示を確認。[操作・検証・正式の適用順](runbooks/THEME_SOURCE_IMAGE_INTAKE.md)。

2026年11月28日 テーマ動画④a 制作室のトークン概算と番組の作画指針を反映｜残り④d 英語版の実掲載確認・正式配備｜全体④まで。制作室 0104ee08。既存記録を使い、一覧・拡大試写・案件の試写と生成履歴に入力／出力、キャッシュの区分を表示。Codexのゴジラ回とClaudeのPLUTO回をAPIで照合し、1440・390pxの実画面で確認。元の台本を引き継ぐだけの試行には元版の数値を加えない。直接依頼の番組文脈にウォークマンのリールの見立てを追記。関連テスト41件と変更JSの構文検査を確認。

2026年11月28日 テーマ動画④c 表紙付きの導入を修正・④d HTTPS βで確認｜残り④d 英語版の実掲載確認・正式配備｜全体④まで。β Web 8122ae06／build 6fIJ23xHJp3v3hLeN1PRh。黒澤映画と『スター・ウォーズ』第12版の1440・390pxで、表紙を見出しの左、本文をその下に配置したことを確認。導入高はそれぞれ308.4・393.8px。画像の遅延と再生窓の状態変化で位置ずれなし。表紙の拡大、共通の×・Esc・背景クリックで閉じる操作、映像のないWebb第9版の導入も確認。関連テスト31件・対象lint・型検査込みbuild成功。

2026年11月28日 テーマ動画④c 導入・再生窓の読み込み時の位置ずれを修正・④d HTTPS βで確認｜残り④d 英語版の実掲載確認・正式配備｜全体④まで。β Web 96eb0640／build lfYNCN_Q_I24zu91uXr-I。黒澤映画と『スター・ウォーズ』第12版の1440・390pxで、サムネイルの遅延後も導入と年表の位置が維持され、再生窓の領域が接続中・成功・失敗で変わらないことを確認。共通の×・背景クリック・Esc、テーマ表紙の拡大、βで実際のYouTubeプレイヤーが開くことも確認。Webb第9版の導入高は従来どおり。関連テスト56件と型検査込みbuild成功。

2026年11月28日 テーマ動画④c 導入と掲載映像の一体表示を実装・④d HTTPS βで確認｜残り④d 英語版の実掲載確認・正式配備｜全体④まで。β Web feaff49c／build VQ-kwaf7ilZvtJ8GCCVck。黒澤映画と『スター・ウォーズ』第12版の日本語動画1本を1800・1440・390pxで確認。1800pxでは映像幅456px、導入高327px。Webb第9版の導入高は更新前と同じ。拡大再生操作、配色切替、表紙用の生成画像を新規スライドから除くことを確認済み。テスト45件・対象lint・型検査込みbuild成功。既存掲載と公開版は保持。[表示と掲載の設計](design/THEME_VIDEO_PUBLICATION_PLAN_20261128.md#④c-テーマtopのアイキャッチと掲載管理)

2026年11月28日 テーマ動画④d βのYouTube照合と実動画の掲載プレビューを確認｜残り④d 実際の掲載の反映確認・正式配備｜全体④まで。既存のβビルドに新しい照合設定を読み込ませ、公開第12版「黒澤映画と『スター・ウォーズ』」で限定公開の日本語動画を選び、画像なしの掲載プレビューを取得した。チャンネル・言語・再生の許可と尺を照合し、試写の前後で掲載件数と設定の世代が同じことを確認。3200／HTTPS βの状態確認済み。制作室の稼働プロセスは生成中のため維持。[制作室の使い方](../prototypes/theme-video/studio/README.md)

2026年11月28日 テーマ動画④c 掲載作品の選択画面と照合失敗時の案内を改善｜残り④d βサイトのYouTube APIキー設定・実動画の掲載確認・正式配備｜全体④まで。作品名・テーマ名の検索とサムネイルを追加し、アイキャッチの画像は任意と明記。実β公開第12版の取得は正常で、YouTube照合設定不足により対象動画のプレビューが503になることを確認。制作室が日英チャンネルIDを照合済み。βの照合が使えない場合は制作室内で掲載の下書きを表示する。[制作室の接続と使い方](../prototypes/theme-video/studio/README.md)

2026年11月28日 テーマ動画④b 投稿画面の既定値と試写を改善｜残り④d 実動画の日英投稿・β掲載、正式配備｜全体④まで。子ども向けではない・教育を日英の初期値にし、作品情報と作者が任意で添えた言語別候補からタグを補う。投稿するMP4を専用プレーヤーで消音試写し、必要ならSRTから映像内字幕入りの別ファイルを作って選べる。投稿用の字幕確認チェックは廃止。[設計](design/THEME_VIDEO_PUBLICATION_PLAN_20261128.md)

2026年11月28日 テーマ動画④a 制作一覧の改善を実装｜残り④d 実動画の日英投稿・β掲載、正式配備｜全体④まで。☆を1〜7、既存の数値を保持。既定は案件の作成が新しい順で、評価によって作成・更新日時を変えない。日英の制作モデル、生成時間の目安、動画の「生成中」を一覧に表示。サムネイルから拡大試写と評価ができ、背景クリック・Escで閉じる。YouTubeは登録済みの日英チャンネルをGoogle APIで照合済み。[制作室の使い方](../prototypes/theme-video/studio/README.md)

2026年11月28日 テーマ動画④a 制作一覧・評価・ゴミ箱、④b 日英YouTubeの投稿画面と再開、④c テーマ掲載、④dの制作室・3200・HTTPS β反映まで完了｜残り④d 実チャンネルのGoogle接続、日英実投稿・実動画のβ掲載確認、正式配備｜全体④まで。制作室 f876e039、β Web faa51c50／build 8U_sz4tenGYdb8F8N_DFG、会員051のみ適用。隔離SQLiteの復元・削除、実Edge 320〜1400px、模擬YouTubeへの同時送信の重複抑止、SRTからMP4への字幕描画、隔離PGでの掲載・旧版解除を確認。稼働先では制作室からHTTPS βのテーマ検索・対象版・画像プレビュー、公開APIの応答を確認。YouTubeチャンネル認証と実投稿、正式の掲載設定は接続後に確認する。[設計と検証経路](design/THEME_VIDEO_PUBLICATION_PLAN_20261128.md) ／ [制作室の接続と使い方](../prototypes/theme-video/studio/README.md)

2026年11月28日 テーマ動画④の設計・実装計画を作成｜残り④a 制作一覧・評価・ゴミ箱、④b 日英YouTube投稿、④c テーマ掲載、④d 配置・通し確認｜全体④まで。限定公開を投稿の初期値とし、テーマ掲載は別の操作。βは既存の試験映像を使って独立した公開テーマで確認する。投稿用MP4には画面内字幕を入れ、CCオフ・ミュートで日英と縦横を試写する方針を追記。今回の変更は設計文書。[設計と必要な準備](design/THEME_VIDEO_PUBLICATION_PLAN_20261128.md)

2026年11月27日 初代ドラゴンクエストのテーマから、独立のRemotion作品「さいしょの扉が、開かない。」を制作。初代ファミコン版の取扱説明書と堀井雄二の回想を照合し、王さまの部屋で窓が一手ずつ選択肢を見せる様子と、宝箱の上からカギを取る操作を作画した。共通の四音、日本語音声・字幕、編集ソースを保存。[映像と制作記録](../prototypes/theme-video/dragon-quest-remotion/README.md)

2026年11月27日 映像制作室の新規案件で、一人のCodexに一本の動画を直接依頼できるようにした。番組共通の前提を毎回渡し、テーマの切り口、画材、編集と分担を作者に委ねる。制作室は実際の依頼、言語別の原稿・編集ソース・完成映像と採用を管理する。実際のCodex CLIと模擬の生成サービスで、補助担当が共通の見本を開き、返したPNGを作者が読み込めることを確認。隔離環境でのRemotion実描画、台帳へのMP4取込みも確認した。実案件の再生成と新しい方式での作品の品質評価は行っていない。[制作方針](design/THEME_VIDEO_OPERATIONS.md#一人の作者に一本を依頼する2026年11月27日)

2026年11月27日 映像制作室の改稿を監督の直接編集に変更。原画・文字・音を場面単位で直し、別の場面の素材を選んで作画を依頼できる。ドラクエの旧試行の複製で、10場面と2回の改稿履歴を3回目の試写画像と照合。次のモデル依頼が残った場面2の編集になること、場面7の前後を音付き7.875秒で試写できることを確認した。制作中の試行への再生成は行っていない。[制作と試写](design/THEME_VIDEO_OPERATIONS.md)

2026-11-26 映像制作室で、保存案の演出例と運営者の指定を区別。追加資料を求めた演出稿は、調査の前に保存稿と既存の根拠で制作を続けられるかを編集判断する。ドラクエ第28版の試行の複製で、再開時に12場面の稿と24件の参照資料が編集判断へ渡ることを確認。稼働中の試行の再開・生成は行っていない。停止画面から保存資料を使う再開と、同じテーマから自由に企画する入口を選べる。[制作方式](design/THEME_VIDEO_OPERATIONS.md#テーマと保存案から制作を始める)

2026-11-26 映像制作室の新規制作を、題材から原画・動き・音を作る方式へ変更。演出、作画、実画の初見、編集、日英書き出しを接続。独立した小作例「紙のさかな」はSol／高で一度、自動制作して16.25秒のMP4になった。魚の切り抜きと帯の関係は後半で成立し、前半では帯の移動が色のフェードに変わる問題が残った。制作中の案件の再生成は行っていない。[制作方式](design/THEME_VIDEO_OPERATIONS.md#現行の制作方式2026年11月26日) ／ [自動生成した試写](../prototypes/theme-video/studio/assets/paper-fish.ja.mp4)

2026-11-26 動画制作室で『影武者』試行2の完成版を確認。本編12場面がすべて同じ出典カードで、最終審査の6項目はいずれも語りからの引用だった。新規の日本語先行制作では、観客が画面からたどれる発見を改稿・独立確認に含める。出典のある二者間の交換を描けるようにし、通常の入口にはウォークマン回の4音を接続。開発検証は架空の場面の日英書き出しと描画・音声の照合まで。実案件の再生成は行っていない。[完成版からの見直し](design/THEME_VIDEO_OPERATIONS.md#台本の構成を決める順序)

2026-11-26 動画制作室の自動改稿で、2稿目で新しい指摘に進んだ試行を続行できるよう変更。出典カードの白地を台本・日英描画・独立確認に通した。『影武者』試行2は旧記録の複製で12場面と白地の指摘を保ち、第3稿からの再開を確認。実試行は開発側の再開で第3稿の白地指定まで保存し、運営者の意向を受けて最終照合前に中断。今後の開発検証は隔離して行い、制作中案件の生成は運営者の操作・明示依頼から進める。[制作室の改稿手順](../prototypes/theme-video/studio/README.md#制作が止まったとき)

2026-11-26 動画制作室の停止報告を、テーマと企画、止まった理由、届かない視聴体験、実行できる対処の順に整理。資料待ち・要改稿・技術的な失敗・中断・台本確認を区別し、既存の映画案件には保存済みの編集判断と元案の発見を表示する。保存済みの日本語台本を使う新試行では、対象の試行番号と言語を固定する。[制作が止まったとき](../prototypes/theme-video/studio/README.md#制作が止まったとき)

2026-11-26 動画制作室で、資料待ちに入る前に根拠の使い方と企画を再検討する工程を追加。批評の帰属、番組の読み、実演の範囲を台本・初見確認・英訳で確認する。第17版「画面の端から、次の世界」は保存済み調査をSol／Ultraで読み直し、元試行と11回分の調査履歴を保持して、自作のワイプと批評を見せる別案を保存。新試行は画面で選択してから開始する。[制作室の運用](../prototypes/theme-video/studio/README.md)

2026-11-26 テーマ制作の継続は、正式切替・運用変更・既存案件の独立見直しと日英公開・次の定期案件で最初の制作成果の保存確認まで完了。ダーウィンとウォレスは独立見直しで第9版を合格とし、案件版444で日英公開。後日対応4件を保持。続いて『ねずみとり』の別題材を契約2で作成し、出典4件と日英11項目の年表案を案件版1で読み戻した。 [本番反映と実案件の記録](runbooks/THEME_PRODUCTION_CONTINUITY.md#11月26日の本番切替記録)

2026-11-26 開発PCの①容量調査・②制作室の自動起動・③容量対策と実機確認まで完了。ログオン用タスクを重ねて起動しても同じ制作室で既存7案件を読戻し。Ubuntu内で18.65 GiBを回収し、旧リリース10回分のDockerイメージ12個を封印済みアーカイブと照合して整理。日曜の定期整理を登録。Cの空きは約11 GiBで、物理回収には別途オフライン圧縮が必要。[計測値と保守手順](runbooks/DEV_STORAGE.md)

2026-11-26 テーマ制作の継続は、正式切替・ガイド第26版・両予定の指示更新・ダーウィンとウォレスの待機条件移行まで完了｜次は通常Chatの制作引継ぎと独立見直し｜全体は別題材の定期案件で最初の制作成果が保存されるまで。正式Webと4 Workerは `a9b8a84c`／build `YbHfEJTnvcfoN6kZHAVxx`。会員51件・知識13件の台帳と公開世代 `k75-5083ca0171903c7269ad1642ca877031` を照合。本番Appの新定義、後日対応と退避一覧を読戻し。ガイドは基準26・画面要件15。制作00分・見直し30分の指示を全文確認し、案件版431で作業版9と後日対応3件・未決送信0を確認。 [判断と切替の手順](runbooks/THEME_PRODUCTION_CONTINUITY.md)

2026-11-26 テーマ制作の継続は、HTTPS βの復旧と正式配備候補の封印まで完了｜残りは正式切替・ガイドと予定の更新・実案件の確認｜全体は別題材の定期案件で最初の制作成果が保存されるまで。HTTPS βはbuild `33nM4zS9pYNRtOmDQ82J9` の運営画面と認証済みMCPを読戻し。受入済みsource `a9b8a84c` から正式候補build `YbHfEJTnvcfoN6kZHAVxx` を固定し、Web・知識3 Worker・専用プレビューWorkerを対象にする。正式は `74d05fad`、会員台帳51件・知識台帳13件、ガイド第25版。正式切替は既存の承認手順を使用する。[判断と切替の手順](runbooks/THEME_PRODUCTION_CONTINUITY.md)

2026-11-25 テーマ動画③cの追加調査・再企画・資料待ちを実案件で確認。黒澤・スターウォーズの試行1（日本語、Sol／Ultra）は9ページの10箇所を照合し、同じ試行に保存した。調査履歴は完了4回、更新中の旧形式と新形式の不一致で再開したものが1回。『隠し砦の三悪人』で二人が別れた直後と、『スター・ウォーズ』でルークが帰宅を急ぐ場面が比較候補。両作の特定版で境界がどちらに進み、誰が映るかを示せる比較図が残り、台本と映像は未確定。「資料待ち」の理由・引用・再開操作を実画面で確認した。全体は④まで。[試行の調査記録](http://127.0.0.1:3269/#case/d69be6326f284414a2aea385024aa22f)

この案件では、制作室とは別に、農民が別れた後に太平がひとりで坂を登る場面へのワイプを記したMeadの論文と、宇宙船と砂漠が斜めの境界で同居する『スター・ウォーズ』のコマを掲載したDaviesの研究を確認した。使った本編の版や比較する二つの場面の進行方向を、これらの記述だけから揃えることはできない。[Meadの論文6ページ](https://dialnet.unirioja.es/descarga/articulo/5575838.pdf#page=6) ／ [Daviesの発表論文・図1](https://papers.iafor.org/wp-content/uploads/papers/kamc2021/KAMC2021_60706.pdf#page=4)

2026-11-25 テーマ制作の継続：実装・隔離検証・3200反映・正式移行準備まで完了。制作／MCP 62件、運営UI 6件、運営登録・訳文のAI送信0と一般投稿の審査を確認。app `a9b8a84c`／build `ow8IyDoiBd0FzQPE2BJti`。ローカルのdataset／運営ページ200、匿名の後日対応404、βガイド12（基準12／画面要件7）を読戻し。HTTPS βはCloudflareの期限切れ画面を返し、外部到達は未確認。正式は既存build、ダーウィンとウォレスは作業第9版・案件版416・未決0。正式切替と作品の独立見直しは移行後の工程。 [判断と切替の手順](runbooks/THEME_PRODUCTION_CONTINUITY.md)

2026-11-24 知識DB最適化：③本番の初回整理・④容量と正式HTTPSの最終確認まで完了｜全体④まで。整理候補0・公開1,066世代処理・巡回365万行減。旧カーソル410と固定版一致、PG総割当11.84→11.33 GB、旧Record割当8.51 GBが残存。正式HTTPSのp95は検索268／続き238／隣接320 ms。[最終実測](verification/KNOWLEDGE_RETENTION_20261119.md#11月24日の最終確認)。

2026-11-25 テーマ動画は③aの作画・構図の試作に続き、③bの動画案の保存・複数案件での再利用、PCでの試写と履歴の並列表示、脚本検査の指摘を同じ工程に返す改稿まで実装。保存初稿を使った検証では、Webb試行15は追加生成なしで9場面を受理し、試行16はAstra／Ultraが1回で第8場面の読み指定だけを修正した。ウォークマンの公開第17版からAstra／高、切り口は空欄で新しく3案を生成し、未選択のまま再起動後も制作室で開けた。案の保留、再訪後に同じテーマ版から制作、使用した案件への再訪を検証用台帳で確認。③bの残りはWebbと別題材の初回脚本・映像の比較、③cは不足した工程の組み込みと再試写。③cで試行単位の追加資料の収集・原文照合・再執筆を接続。公開テーマへの還元は今後の設計。全体は④公開先とテーマ掲載の接続まで。[保存した動画案](http://127.0.0.1:3269/#ideas) ／ [空気感の見本](design/THEME_VIDEO_CHANNEL.md#このチャンネルを選ぶ理由) ／ [段階ごとの完了条件](design/THEME_VIDEO_OPERATIONS.md)

2026-11-23 知識DB最適化：③本番の初回整理完了、④容量・正式HTTPSの事後実測まで完了｜残り④ 11月24日の最終監査と再測定｜全体④まで。整理候補0、公開1,002世代の処理、巡回一覧327万行減、旧カーソル410・固定版一致。PG割当11.84→11.32 GB、HTTPS応答は事前値を上回り変動も観測。[事後実測](verification/KNOWLEDGE_RETENTION_20261119.md#11月23日の本番確認)。

2026-11-23 Issue #81の本番ガイド第15版の構造化・新旧API読戻し・履歴保全と評価影響確認まで完了。既存案件・公開データ・予定設定への操作なし。残りは承認後の見直し・制作予定の切替、全体は新方式の実予定1案件での受入まで。 [第15版の実測](verification/THEME_WORK_GUIDES_PRODUCTION_20261123.md#本番品質ガイドの第15版への構造化)

2026-11-23 Issue #81第1段階の正式配備・会員050・読戻しまで完了。正式 `74d05fad`／build `U9jyiCcymmTGXPsIV2oWP`、Webと4 Worker、会員51／知識13。第14版・既存案件・公開経路を確認。ガイド構造化・予定切替は承認待ち。全体は新方式の実予定1案件での受入まで。 [第1段階の実測と復旧](verification/THEME_WORK_GUIDES_PRODUCTION_20261123.md#第1段階の本番反映と読戻し)

2026-11-23 Issue #81の正式監査・影響確認・資材固定まで完了。現行ガイド第14版を保つコード＋会員050が最初の承認範囲。構造化保存、独立見直しの再開、制作の新規契約2はその後。全体は実予定の新方式1案件での受入まで。 [影響・切替・復旧の準備記録](verification/THEME_WORK_GUIDES_PRODUCTION_20261123.md)

2026-11-23 Issue #80の採否判断まで完了。黒澤の非公開1ペアを同条件で比較し、Webbと合わせて動的ガイドを採用。黒澤の英訳・根拠導線は作品側の残件。正式反映は別承認。 [黒澤比較と採否](verification/THEME_WORK_GUIDES_EVIDENCE_20261123.md#黒澤の同条件比較)

2026-11-23 Issue #80のβ修正・日英20枚のChatGPT Web視認・同条件Webb 1ペアの独立比較まで完了。全体は動的ガイドの本番採否まで。両案とも要修正で、黒澤の翻訳・出典補正と別題材の同条件比較が残る。 [原因・証拠・比較結果](verification/THEME_WORK_GUIDES_EVIDENCE_20261123.md)

2026-11-23 Issue #79 のβ比較準備A完了。2題材・4ペアと再開試験2ペアを非公開で用意し、開始データと受付を照合。全体の残りはBのChatGPT Web独立起動による作品品質・作業量・再開の比較。 [案件IDと比較手順](verification/THEME_WORK_GUIDES_COMPARISON_20261123.md)

2026-11-23 Issue #78 の管理用ガイド空応答をβで修正。版・必須本文・5節・履歴と、更新済みβ Appの新規通常Chatで本文ページの終端まで確認。Web build `QxQxq_0J_KQh_6LMoCO54`、回帰58件。 [切り分け・検証記録](verification/THEME_WORK_GUIDES_BETA_20261123.md#追補--issue-78-の管理用読み取り)

2026-11-23 動的作業ガイドのβ実装・技術検証まで完了。Web／画面採取Workerと会員050を反映し、56件と非公開案件の受付再開・PNG取得・要修正の保存を確認。ChatGPT Webでの新ツール実利用と複数起動の比較が残る。 [β実測と比較手順](verification/THEME_WORK_GUIDES_BETA_20261123.md)

2026-11-23 記録詳細の画像レイアウトを正式反映し、日英のPC・スマートフォンで中央表示・拡大を確認。Webのみ更新。アプリ `4e9ea9da`、β build `2YhIu7BZkqtjP0ynP-x_L`、正式 build `wq3tH5qGxsQwA53htv1em`。黒澤の確認用画像はβのみ。 [切替・検証・復旧の記録](verification/THEME_TIMELINE_EDITORIAL_RELEASE_20261122.md#記録詳細の画像レイアウトを正式反映)

2026-11-22 年表の記録画像登録・角丸表示・詳細への遷移を正式反映。Web／4 Worker・認証済みAPI・既存公開画面を確認。アプリ `9a395419`、β build `R5l9_1ewj1cGlIWdNOJ8x`、正式 build `t5qLsCpLkl9FGwOFmON7Q`。ChatGPT WebのApp定義更新は `generatedImage.target` を使う段階で確認する。 [切替・検証・復旧の記録](verification/THEME_TIMELINE_EDITORIAL_RELEASE_20261122.md#年表の記録画像を正式反映)

2026-11-22 年表画像を枠線なしの7px角丸に調整。3200／HTTPS βで日英・PC／スマートフォンの角丸と、左端の位置・詳細への遷移を確認。β build `R5l9_1ewj1cGlIWdNOJ8x`。本番反映は別工程。

2026-11-22 年表のサムネイル左端を見出しにそろえ、画像でも記録の詳細を開くよう変更。3200／HTTPS βで日英・PC／スマートフォンの位置、詳細からの拡大、出典と自動画面採取を確認。β build `gZLGzIzh8498Y20ah2_6c`。本番反映は別工程。

2026-11-22 年表の記録画像を3200／HTTPS βへ反映し、日英・PC／スマートフォンの年表・詳細・拡大表示、匿名画像取得の拒否、既存の表紙と制作経路を確認。スマートフォン幅では日付をそろえて画像を下へ配置した。β build `FTQlQVP80i7WhjhnlwPLG`。本番反映は別工程。 [登録・読み戻しの契約](design/KNOWLEDGE_CHATGPT_THEME_REGISTRATION.md#年表の記録画像)

2026-11-22 #77 年表編集契約を正式反映し、Web／4 Worker・認証済みAPI・日英の公開画面確認まで完了。アプリ `3f388eb5`、正式 build `UxEm5YCPPjAvD5m9GGl4P`。ルート66の編集と独立見直しはChatGPT側の工程。 [切替・検証・復旧の記録](verification/THEME_TIMELINE_EDITORIAL_RELEASE_20261122.md)

TOP紹介テーマとテーマ詳細の表示調整を正式反映・配信確認まで完了。アプリ `1ed7db46`、β build `SmfjUtGpfgAo8mXZtbDpr`、正式 build `o7DaleY5Log8O3tDmkuVb`。Webのみ切替、会員50／知識13の台帳と各Workerを照合。公開世代 `k75-da4c11ef85364b596a18f6bcdf2036f7`、退避先 `/opt/graph-knowledge/backups/release-1ed7db4668cb-3f5d4d7a473e93a3`。TOP・詳細の3:2トリミング、PCのホバー、元画像モーダル、320・390・796・801・1440pxでの案内配置と往復を正式HTTPSで確認。

2026-11-21 自動生成画像の公開クレジットを専用Workerへ正式反映し、稼働イメージ・コード・HTTPS読取を照合｜本番テストテーマの生成・更新は利用者が確認中｜反映工程は切替と稼働確認まで完了。 [公開クレジットの正式反映](runbooks/THEME_AUTOMATION.md#自動生成画像の公開クレジット)。

2026-11-21 #76 表示改善を正式反映し、Web／4 Worker・台帳・運営画面JS／CSSと既存App読取まで確認｜ブラウザ実視認はβで確認済み、正式の認証済み画面はComputer UseのURL判定で未確認｜正式切替と配信照合まで完了。 [表示改善の正式反映](runbooks/THEME_AUTOMATION.md#76-表示改善の正式反映)。

2026-11-21 #76 表示改善の正式監査・移行なしの照合・専用Workerの同一build固定・VPS転送照合まで完了｜残り正式切替と配信確認｜全体は正式の運営画面確認まで。 [表示改善の正式切替候補](runbooks/THEME_AUTOMATION.md#76-表示改善の正式切替候補)。

2026-11-21 #76 案件と内側の開閉範囲を明示し、全体評価を一行に折り畳むUIをPC／スマホ・3200／HTTPS βで確認｜残りこのUIの正式反映｜全体は正式の運営画面確認まで。 [案件の開閉範囲](runbooks/THEME_AUTOMATION.md#案件の開閉範囲を明確化)。

2026-11-21 #76 本番の通常Webb旧案件と終了履歴を照合し、内容優先の運営一覧と一括更新をPC／スマホ・3200／HTTPS βで確認｜残り表示改善の正式反映｜全体は正式の運営画面確認まで。 [運営一覧の表示改善](runbooks/THEME_AUTOMATION.md#76-運営一覧の表示改善)。

2026-11-21 #76 本番切替・会員049・画面採取Worker・公開経路と既存App読取まで確認｜残り認証済みの案件検索で通常Webbの案件IDと理由の照合｜全体は正式での案件照合まで。 [正式切替の実測](runbooks/THEME_AUTOMATION.md#76-正式切替の実測)。

2026-11-21 #76 正式監査・会員049の照合・Webと画面採取Workerの同一build固定・VPS転送照合まで完了｜残り承認・正式切替と通常Webbの読み取り｜全体は正式の案件照合と既存経路確認まで。 [切替候補と復旧](runbooks/THEME_AUTOMATION.md#76-正式切替候補と復旧)。

2026-11-21 #76 案件検索・公開と案件状態の併記・公開を伴わない終了を実装し、隔離回帰と3200／HTTPS βを確認｜残り正式監査・承認・切替、Appで通常Webbの案件を読み戻し｜全体は正式での案件照合と既存経路確認まで。 [案件管理の運用記録](runbooks/THEME_AUTOMATION.md#2026-11-21-制作案件の検索と終了)。

2026-11-21 本番Web単発で実画像1枚・日英作業版2・PC／スマートフォンPNG8枚の実視認と診断・実行権解放まで確認｜残り既存3予定の対象回とクレジット引落額の照合｜全体は正式の対象回での無人完走と障害復旧の受入まで。 [本番Web単発統合検証](runbooks/THEME_AUTOMATION.md#2026-11-21-本番webの単発統合検証)。

2026-11-21 本番OpenAI画像生成APIを有効化し、単発検証専用の非公開テーマを本番の定期制作枠と分離して準備｜残りWeb単発予定からの実画像1枚・作業版関連付け・PNG・診断と既存3予定の対象回確認｜全体は正式の対象回での無人完走と障害復旧の受入まで。 [本番画像生成APIとWeb単発検証](runbooks/THEME_AUTOMATION.md#2026-11-21-本番画像生成apiの有効化とweb単発検証)。

2026-11-21 OpenAI画像生成APIの正式資材にUTC日次30送信・30枚のガードを固定し、隔離DBで上限到達時の待機を確認｜残り実績・利用枠照合と送信の有効化、ヴァイキング再開・Web予定3件の受入｜全体は正式の対象回での無人完走と障害復旧の受入まで。 [画像生成APIの正式接続準備](runbooks/THEME_AUTOMATION.md#2026-11-21-openai画像生成apiの正式接続準備)。

2026-11-21 正式Workerの運営者設定を修正し、ヴァイキング案件で認証済みPNG全12枚・診断・実行権解放まで確認｜残りOpenAI画像生成APIの利用額・利用枠照合と有効化、Web予定3件の対象回受入｜全体は正式の対象回での無人完走と障害復旧の受入まで。 [正式PNGの再検証](runbooks/THEME_AUTOMATION.md#2026-11-21-正式workerの運営者認可)。

2026-11-21 正式の画面採取WorkerとAPIを有効化し、Chromium起動・既存App・未認証遮断を確認｜残り本番Appの新ツール読み戻しと案件の認証済みPNG取得、OpenAI画像生成APIの利用額照合、Web予定3件の受入｜全体は正式の対象回での無人完走と障害復旧の受入まで。 [画面採取の有効化結果](runbooks/THEME_AUTOMATION.md#2026-11-21-正式の画面採取有効化)。

2026-11-21 正式互換性切替・会員047／048・既存経路のHTTPS／MCP確認まで完了｜残り専用Workerと画面採取の有効化・画像課金照合・Web予定3件の結果照合｜全体は正式の対象回での無人完走と障害復旧の受入まで。正式 `8KGRoVvhFNgTYCT3r5L3x`／e4946790。 [適用結果と残る受入工程](runbooks/THEME_AUTOMATION.md#2026-11-21-正式互換性切替の進行と全体の受入)。

2026-11-21 正式監査・OAuth再利用防止修正・β再検証と正式用Workerの隔離起動・資材固定まで完了｜残り切替承認・本番反映・課金照合｜全体は正式の対象回での無人完走と障害復旧の受入まで。候補e4946790／β `2bjzTiD-PDfaRmHShLyBH`。 [正式切替候補](runbooks/THEME_AUTOMATION.md#2026-11-21-正式切替候補の準備記録)。

2026-11-21 β通常チャットと単発予定で実画像付きPNG8枚の視認・全体評価の保存を確認｜今回の実行検証はここまで、残りクレジット照合・OAuth残件・正式切替承認｜全体は正式の対象回での無人完走と障害復旧の受入まで。ガイド第6版・needs-changes・公開0件。 [実行照合](runbooks/THEME_AUTOMATION.md#2026-11-21-β単発予定でpng視認全体評価を確認)。

2026-11-21 実接続のトークン更新401をJWTの有効開始時刻に切り分け、修正・β反映・実画像付きPNG8枚の再採取まで完了｜残り修正後のChatGPT Web連続読取とテスト予定のPNG視認・全体評価｜全体はテーマ自動制作のβ統合検証まで。β build `4JpkEG3jRrLNTeHXjsUmD`。 [実測・修正・再開](runbooks/BETA_TUNNEL.md#2026-11-21-時刻同期後の再発とβの修正)。

2026-11-21 β App接続確認の失敗をトークン交換とMCPに切り分け、時刻境界の再現まで完了｜残り管理者の時刻同期・実接続再検証・PNG8枚のAI視認と全体評価｜全体はテーマ自動制作のβ統合検証まで。[β接続の切分け](runbooks/BETA_TUNNEL.md#2026-11-21-β-appの接続確認と時刻)。

2026-11-21 テーマ自動制作の実画像1枚・非公開作業版・PC／スマートフォンの証拠取得・β Worker再起動後の診断照合まで完了｜残り特典クレジットの確定照合、ChatGPT Webの別テスト予定での目視と全体評価、正式切替承認｜全体は正式の対象回での無人完走と障害復旧の受入まで。[統合検証と引継ぎ](runbooks/THEME_AUTOMATION.md#2026-11-21-実生成の追加β結果)。

2026-11-21 テーマ自動制作の実生成を1受付に制限し使用量を保存｜無課金βの診断をWorker再起動後に再照合｜残り既存課金設定の接続、実生成・Webテスト予定の視認と評価、正式切替承認｜全体は正式の対象回での無人完走と障害復旧の受入まで。[統合検証と引継ぎ](runbooks/THEME_AUTOMATION.md#2026-11-21-実生成とweb予定の統合検証)。

2026-11-20 テーマ自動制作 ①画像API・②実画面証拠・③永続診断を実装し無課金β検証まで完了｜残り実生成の承認・評価、ChatGPT Web実予定のPNG視認と正式切替｜全体は正式の対象回での無人完走と障害復旧の受入まで。β build f7eM29UJ1wCbvjJ33WwC1・会員047。[全体設計](design/THEME_PRODUCTION_AUTOMATION_20261120.md)・[検証・引継ぎ](runbooks/THEME_AUTOMATION.md)。

2026-11-20 テーマ制作の外部制約 ①案件記録と取得可能な本番ログの照合・②切分けログと運営者ブラウザ工具の実装／回帰／3200・HTTPS β反映まで完了｜残り③正式反映とWeb予定引継ぎ・ヴァイキングの実案件再開｜全体③まで。source c9030b8d／β l4ggiYTMO5haoHa8t7pih。隔離計172件、β公開200／匿名プレビュー404。Caddyアクセスログ未設定・当時のWebログは取得できず、過去要求の未到達は推定。 [状況と再開手順](runbooks/THEME_PRODUCTION_EXTERNAL_BLOCKERS.md)。

2026-11-20 テーマ管理API ⑤-a監査・⑤-b承認と転送・⑤-c正式切替・⑤-d本番Appの新APIと定期実行設定の保存確認まで完了｜残りChatGPT Webの対象回3件の実行結果照合｜全体⑤まで。source 89fb67b0／正式 Z_Qv5CFufUf3HwEDuiPdL／会員47・知識13。最新の読取では制作受付は解説参照の検証で差し戻し。[正式移行と各予定への引継ぎ](verification/THEME_EDITORIAL_PUBLICATION_20261120.md)。

2026-11-20 テーマ管理API：①版分離・②通常公開とガイド・③隔離回帰・④3200／HTTPS β、既存β App更新と通常Chatの正規URL確認まで完了｜残り⑤正式の監査・承認・切替、ChatGPT Web予定3件の引継ぎと実行確認｜全体⑤まで。source f852a3db／β 24aEt-CJv5f0R_JSnqHOy、会員47／知識12。通常公開成功と制作・見直し・収集の書込みは隔離DBで確認。正式と予定プロンプトは未変更。[検証と各予定への引継ぎ](verification/THEME_EDITORIAL_PUBLICATION_20261120.md)。

2026-11-19 知識DB最適化の残工程：③本番自動整理の有効化と巡回初回まで完了｜残り③巡回の残対象・11月22日13:25以降の旧公開世代の実処理、④容量・性能比較｜今回④まで。7日／72時間を実稼働で確認。初回4一覧・11,885行減、原本8,611版・固定文脈2,169件・両巡回checkpointを照合。PG割当は初回時点で同じ。読み取り専用の事後監査を予約済み。[実測と次回時刻](verification/KNOWLEDGE_RETENTION_20261119.md#有効化直後の実測)。

2026-11-19 知識DB最適化の残工程：②正式DBの事前監査まで完了｜残り③本番自動整理の保留解除・実データ処理、④容量・性能比較｜今回④まで。巡回候補2,101一覧、公開対象は現時点で0世代、次の旧ready期限11月22日13:25:38 JST。知識DB11.84 GB、VPS空き61.46 GB。両Workerは稼働、自動整理は無効。[正式の事前測定](verification/KNOWLEDGE_RETENTION_20261119.md#正式dbの整理前計測)。

2026-11-19 知識DB最適化の残工程：①承認範囲確認と旧036テスト修正、②隔離30件・操作4件と正式HTTPS事前測定、VPSの集計資材照合まで完了｜残り②正式DB事前集計、③巡回7日／公開72時間の承認・実データ整理、④容量・性能比較｜今回④まで。012と共通公開手順は適用・整備済み。正式の自動整理と容量回復は未完了。[現在地・条件・測定](verification/KNOWLEDGE_RETENTION_20261119.md)。

2026-11-19 共通本番公開手順：①既存手順・台帳確認、②変更範囲の計画・切替・復旧を統合、③隔離Compose／実PostgreSQLの切替・旧版復帰・途中再開と正式／βの読取確認まで完了｜今回③まで。通常の公開入口を共通化。実際の012直前台帳とβの証拠から知識012だけを選ぶことを確認。正式build z4msL0EMPkA1qWbFFCKcU、β C8IsB-9clWQwv0Yjue0tS。共通手順での正式切替は次回の承認済み公開から。自動整理は保留。[共通手順](runbooks/PRODUCTION_RELEASE.md)。

2026-11-19 知識DBの正式切替：①準備・②本番012とWeb／知識3 Worker切替・③正式HTTPS確認まで完了｜今回③まで。source 977903e7／正式 z4msL0EMPkA1qWbFFCKcU／β C8IsB-9clWQwv0Yjue0tS。会員47／知識12、原本8,574版・公開2,169件・旧カーソル／固定版を保全。自動整理は保留。[正式確認記録](verification/KNOWLEDGE_PUBLICATION_STORAGE_20261119.md#正式切替と切替後の確認)。

2026-11-19 知識DBの正式切替：①承認・現行011のHTTP照合・固定build／VPS資材照合完了｜残り②本人sudoで012・Web／Worker切替、③正式経路の確認｜今回③まで。source 977903e7／正式候補 z4msL0EMPkA1qWbFFCKcU、β C8IsB-9clWQwv0Yjue0tS。自動整理は保留。[実測と管理者の実行入口](verification/KNOWLEDGE_PUBLICATION_STORAGE_20261119.md#正式切替資材と実行待ち)。

2026-11-19 知識DBの公開投影と巡回台帳：①参照調査・②共用投影と期限整理・③隔離比較・④3200／HTTPS βと本番移行手順まで完了｜今回④まで。source 977903e7／β C8IsB-9clWQwv0Yjue0tS、知識012。合成の同一負荷でDB155.44→37.71MB・18→10世代、βの旧カーソル／固定版と原本7,822版を保全。βの条件なし検索の遅延を主キー照合で修正し最終HTTPS306ms。本番未適用、期限整理は隔離で検証済みでβでは未有効化。[設計](design/KNOWLEDGE_PUBLICATION_STORAGE.md)・[実測](verification/KNOWLEDGE_PUBLICATION_STORAGE_20261119.md)・[移行・復帰](runbooks/KNOWLEDGE_PUBLICATION_STORAGE.md)。

2026-11-19 資料収集の公開分離：④修正版7bd4e557の固定build／β・App確認と正式転送照合まで完了｜残り④本人sudoで正式適用・Webb29復旧／最終確認｜全体④まで。正式候補8JAqMFTgOxwZF46rOMvp7／β5bJDIF63j81B1oYEcI6Lx。全DB再backup・復元は省略し検証済み同一011と対象メタデータ保全を使用。案件／原稿／予定は維持。[記録](verification/COLLECTION_THEME_PUBLICATION_20261119.md)。

2026-11-19 資料収集の公開分離：④停止原因を未完了案件の存在による過剰拒否と特定し、進行中見直し／後続私的原稿を保持する限定復旧へ修正、主要56件・型／Lint・配置6件が合格｜残り④固定build・β再確認・正式適用／Webb復旧｜全体④まで。本番は稼働・公開28／head29維持、予定／原稿／案件は未変更。[記録](verification/COLLECTION_THEME_PUBLICATION_20261119.md)。

2026-11-19 資料収集の公開分離：④本番適用前の隔離復旧で停止、正式HTTP／Appの稼働とWebb公開28／head29維持を確認｜残り④root例外の診断・修正・正式適用／Webb復旧｜全体④まで。診断出力の不足を修正し、稼働系を変更しない既存backup再現モードと6件ガードを確認・転送hash照合済み。本番011・Web／Worker切替は未実施。[記録](verification/COLLECTION_THEME_PUBLICATION_20261119.md)。

2026-11-19 資料収集と制作の分離：①経路／Webb履歴監査・②実装011・③隔離回帰79件／型・Lint・④固定Web／Worker build、β011／HTTPS／既存App読取、正式転送hash照合まで完了｜残り④本人sudoで正式反映・Webb29公開復旧・正式確認｜全体④まで。app source48a21533／正式候補9sn6e2_Y8JF_dIJOqij9h／βT90bycRtIRqke2ShzqRsE。本番は未変更、予定／ガイド本文／既存原稿は保持。[検証](verification/COLLECTION_THEME_PUBLICATION_20261119.md)。

2026-11-19 資料収集とテーマ制作の分離：①経路／Webb28→29の受入履歴監査・②公開／作業分岐、訳文継承、完了済み案件の扱いを実装｜③隔離回帰中、残り④β／正式反映・Webb限定復旧｜全体④まで。[設計](design/COLLECTION_THEME_PUBLICATION_20261119.md)。

2026-11-19 スマホ表示3点と戻り導線：①確認・②実装／回帰・③β／正式Web反映と正式HTTP・390／1280px Graph／隣接一覧、実Chromeの運営一覧／375px・残作業開閉・プレビュー→制作一覧の戻りまで完了｜全体③まで完了。sourcea1ca2e7b／正式b-6Zi81Rn4b42IMUe8Mew／βYsdByjjz6tjlDvSmTAKce。member47／knowledge10、Worker・設定・既存訳文850版を保持し、実内容・案件・予定・MCPは未変更。残る実機確認はiPhone／Safari。[検証と復旧](verification/MOBILE_GRAPH_OPERATIONS_20261118.md)。

2026-11-19 スマホ表示3点の追補：③初回正式反映とGraph／隣接／運営一覧の正式確認、戻りリンク修正のβ2往復・HTTPS・固定build・本番転送hash照合まで完了｜残り③本人sudoで戻りリンクのWeb追補・正式往復確認｜全体③まで。初回正式af9d4fb8／lIpkQZTjUgXMU7eEDBDk1、追補sourcea1ca2e7b／βYsdByjjz6tjlDvSmTAKce／正式候補b-6Zi81Rn4b42IMUe8Mew。DB・Worker・設定・実内容・予定は保持。iPhone実機は未確認。[検証](verification/MOBILE_GRAPH_OPERATIONS_20261118.md)。

2026-11-18 スマホ表示3点：①確認・②実装／回帰・③β／正式Web反映と正式HTTP・390／1280pxのGraph・隣接一覧、実Chromeの運営一覧／375pxフィルタ・残作業開閉・プレビューまで確認｜残り③プレビューから一覧へ戻る1行修正の追加build・β往復・正式追補｜全体③まで。初回正式sourceaf9d4fb8／build lIpkQZTjUgXMU7eEDBDk1、戻り導線修正a1ca2e7b。DB・Worker・設定・訳文850版を保持。実内容・予定・MCPは未変更、iPhone実機は未確認。[検証](verification/MOBILE_GRAPH_OPERATIONS_20261118.md)。

2026-11-18 スマホ表示3点：①確認・②実装／UI・認証回帰・③固定build・β HTTPSと実Chromeの制作一覧・本番転送hash照合まで完了｜残り③本人sudoによる正式Web切替・正式画面確認｜全体③まで。sourceaf9d4fb8／β T3HIaHnqjkEkRXH4phch5／正式候補 lIpkQZTjUgXMU7eEDBDk1。DB・Worker・実内容・予定・MCPは変更しない。iPhone実機は未確認。[検証](verification/MOBILE_GRAPH_OPERATIONS_20261118.md)。

2026-11-18 スマホ表示3点：①現状確認・②通知／鍵の配置、隣接関係の小型化、テーマ制作一覧の既存運営画面への統合と隔離描画まで完了｜残り③固定build・β／正式Web反映・実URL確認｜全体③まで。新規読取APIは既存運営認証と一覧を再利用、実テーマ・案件・予定・DB・Worker・MCPは変更しない。[検証](verification/MOBILE_GRAPH_OPERATIONS_20261118.md)。

2026-11-18 プレビュー復旧・並行制作・容量調査：①原因／設計・②実装046・③隔離／固定build・④β／正式反映、正式HTTP29・日英PC／375px・既存両App更新・暗号化backupのPC回収／復号まで完了｜全体④まで、未検証は実機iPhone・ChatGPT Web予定実行と本番manual実書込み。別件Viking既存受付の項目修正エラーは未操作。runtime2f2dbfaf／正式mX9TdhOPP4-HTYKQJpGhD／βVWTlkSw0YFV0JDhiQgcpK。member47／knowledge10を維持し、Workerは同じ52image。配置probeのHost誤判定による停止は同一新版で復旧、停止前probeとHTTP回帰3件追加。実テーマ／共通知識／guide／予定を変更せず、本番容量12.43GBの約99%が公開断面・巡回一覧、revision0.066%と確認。削除はしない。[検証・復旧](verification/THEME_PRIVATE_PREVIEW_PARALLEL_20261118.md)・[容量調査](verification/DATABASE_CAPACITY_20261118.md)。

2026-11-18 本番復旧対応：046・旧row／owner／共通知識の保持検査後、配置末尾の公開API確認がloopback Hostで403となりWeb／3 Workerを停止｜同じsource2f2dbfaf・schema47/10を保持してサービス再開する復旧手順を転送・照合済み、本人sudo入力待ち｜全体④正式確認まで。Node24 fetchはHost指定も無視することを実ネットワーク試験で確認し、Node HTTPへ変更して明示Host到達を検証。DB復元・本文変更・旧Webへのdowngradeは行わない。

2026-11-18 プレビュー復旧・並行制作：①原因確認・②046と手動workflow・③隔離32／一般30／UI・MCP16・固定build・④β HTTPS15／実Chrome／Appガイドv3まで完了｜残り④本番sudo適用・正式preview／App更新、本番容量集計｜全体④まで。source2f2dbfaf／β VWTlkSw0YFV0JDhiQgcpK／正式候補 mX9TdhOPP4-HTYKQJpGhD。正式資材は転送・現地hash照合済み、実本番は52aeced6のまま。定期設定・実コンテンツ・共通知識を検証操作では変更していない。[検証と復旧](verification/THEME_PRIVATE_PREVIEW_PARALLEL_20261118.md)。

2026-11-18 継続作業＋通常チャット並行制御：①プレビュー404のURL復号漏れ／入口位置修正、②scheduled／manualの分離と046・隔離32件、一般訳文／投稿30件まで完了、③容量はβ6.50GBの98.34%が公開断面・巡回一覧と確認｜残り④型／build・β／本番反映・App更新、③本番最新容量の集計｜全体④まで。βのTurbopack依存エラーは確認済みwebpack版2jvdBAkNF0hibHgPo9jqzへ復旧し、公開buildもwebpackへ固定。本番は52aeced6のまま、手動workflowは未適用。DQは予定実行で公開21／作業22へ進んでおり、再非公開化・本文操作はしない。[並行設計](design/THEME_PRODUCTION_PARALLEL_MANUAL_20261118.md)・[容量](verification/DATABASE_CAPACITY_20261118.md)。

2026-11-18 制作中テーマの非公開化：①設計・②実装・③隔離／固定image回帰とbuild・④β3200／HTTPS匿名15経路・既存Appから非公開作業版の読取まで完了｜残り④本番045／010適用、正式公開境界・Appツール更新、運営者のPC／スマホ実画面確認｜全体④まで。アプリ52aeced6／β2jvdBAkNF0hibHgPo9jqz、正式候補mX5Ty2YU9Jw7NlYdW8llV。正式資材は転送・現地hash照合済みだが未適用、DQ実非公開化は未反映。共通知識の公開維持。β品質ガイド6版だけ契約追記、本番本文4版は未変更。Chrome操作はURLを確定できず安全停止。[実装・検証・残件](verification/THEME_PRIVATE_PUBLICATION_20261118.md)。

2026-11-18 制作中テーマの非公開化：①公開境界設計・②承認公開版／訳文固定・運営者プレビュー／制作完了との連携を実装、③隔離の制作・公開制御25件／取込32件／訳文と一般制限30件／画像・権限・MCP16件／言語・SEO37件まで成功｜残り③画面・buildと追加回帰、④β／正式migration・配置・App接続｜全体④まで。現時点で稼働β・本番は未変更、ドラゴンクエストの実非公開化も未適用。テーマ固有情報だけを保護し、共通知識の公開を維持する。[設計](design/THEME_PRIVATE_PUBLICATION_20261117.md)。

2026-11-17 Webb正規英語ページの是正：①調査・②実装・③隔離／既存回帰・④正式／β配置とGET／描画、既存両App35操作への更新まで完了｜今回の実装・配置工程は④まで完了。runtime5e9794ea／正式 dJLwwh5ypWeIP7go4Rz-Y／β rbgG2la6EPIXEYbI2FyWw。正式Webb日英27・対照英語12は200／本文・SEO照合合格。既存訳文667版・DB／Worker／設定・品質本文を保持。新検査操作の実ChatGPT呼出し、iPhone実機、Google Index登録は未確認として区別。[結果・操作例・復旧](verification/WEBB_LOCALE_PUBLICATION_20261117.md)。

2026-11-17 Webb正規ページの再発防止：①現状確認・②言語別提供版と対象GET検査・③隔離／既存回帰・④最終βの日英GET／390pxまで完了｜残り④本番切替・正式GET／描画・App操作更新｜全体④まで。runtime5e9794ea／β rbgG2la6EPIXEYbI2FyWw、正式候補 dJLwwh5ypWeIP7go4Rz-Y。既存11訳文・品質本文を未変更。接続timeoutとHTTPエラーを区別。[検証と残件](verification/WEBB_LOCALE_PUBLICATION_20261117.md)。

2026-11-17 Webb言語公開：①正式日英／対照GET・品質4版確認、②言語別提供版／対象GET検査の実装、③隔離・既存回帰完了｜残り④build・β／正式・App／実URL描画確認｜全体④まで。先行11訳文は再登録せず、実Theme構成27・品質本文を保持。追加翻訳待ちだけ安全な英語版を維持し、訂正／撤回／固定版を保護。[設計](design/THEME_LOCALE_PUBLICATION_20261117.md)・[検証](verification/WEBB_LOCALE_PUBLICATION_20261117.md)。

2026-11-17 テーマ制作引継ぎ完了：①既存経路・品質ガイド確認／②6 API実装／③隔離・回帰79件／④β・正式044とWeb・既存両App更新・ChatGPT Webの新API実読取まで完了｜全体④まで完了。get_theme_production({})は本人実行の共有結果でnone／case:null／isError:falseを確認。既存内容・予定は未変更、暗号化backupをPC回収・hash照合済み。制作案件の本番書込／通常Web予定での実運用は別途未検証。[操作例・検証・復旧](verification/THEME_PRODUCTION_HANDOFF_20261117.md)。

2026-11-17 テーマ制作引継ぎの接続更新：④本番／βの既存App「ツールを更新」・追加6操作の表示・暗号化backupのPC回収hash照合完了｜残り本番get_theme_productionの実読取確認｜全体④まで。App ID／接続先／権限／予定を保持。通常Web予定での実運用は別途未検証。[結果と入力例](verification/THEME_PRODUCTION_HANDOFF_20261117.md)。

2026-11-17 テーマ制作引継ぎ：④β／正式Web・044反映と既存両Appの新ガイド読取完了｜残りApp追加6操作のツール更新・実呼出し｜全体④まで。source fa35377b／正式 `Aln1PQnmc40z6M7TxIyGK`、会員45／知識9。旧100テーブルの行・所有者を保持し、隔離復元・再実行を確認。画面操作はEsc停止、予定実行の実運用は別途未検証。[検証・例・復旧](verification/THEME_PRODUCTION_HANDOFF_20261117.md)。

2026-11-17 テーマ制作引継ぎの反映準備：④β Web／044／既存Appの新技術ガイド読取完了｜残り正式044復元試験・切替／App追加6操作の更新｜全体④まで。実装fa35377b、β `ivJrd-JvJPxEqQh0hCpxm`、正式候補 `Aln1PQnmc40z6M7TxIyGK`。既存本文・品質ガイド・予定・収集計画を未変更。[検証・接続・復旧](verification/THEME_PRODUCTION_HANDOFF_20261117.md)。

2026-11-17 テーマ制作案件の引継ぎ：①既存API／本番品質ガイド3版の確認・②案件／実行権／保存済み送信と6 MCP操作の実装・③隔離17件／既存登録32件／訳文30件の確認完了｜残り④build・migration・β／正式・既存App確認｜全体④まで。収集計画・予定・品質本文・実テーマの更新は行わず、運営AI0／一般投稿の審査を維持。[設計](design/THEME_PRODUCTION_HANDOFF.md)。

2026-11-16 テーマ画像拡大の正式反映：①本番差分確認・②固定image構築／転送照合・③本人sudoによるWeb切替と正式PC／390px確認まで完了｜今回の全体③まで完了。source `4675179e`／正式build `rkyr-DN02OjLWuFjxoU9Y`。Nas構成版18／ツタンカーメン版6の画像全体・公開credit・開閉と閲覧位置保持を確認。既存訳文620版・会員44／知識9・Worker／設定／原本を保持、DB移行・登録操作なし。βは従来build継続、iPhone実機未確認。[検証・復旧](verification/THEME_IMAGE_DIALOG_20261116.md#正式web反映と画面確認完了)。

2026-11-16 テーマ画像の拡大：①既存表示確認・②実装／17件・③3200／HTTPS βのPC・スマホ・タブレット・横向き確認まで完了｜今回の全体③まで完了。実装e767574c／ef193bd1、β build `nO3lQgJ3iwNSAQ9Ft6FzE`。画像全体をモーダルで読み、×／背景／Escで元へ戻る。背景wheel／touch移動を止め、URL・閲覧位置と画像配置を保持。Web起動時の既存β設定を復帰、DB／登録内容・Worker／本番未変更、iPhone実機未確認。[検証・復帰](verification/THEME_IMAGE_DIALOG_20261116.md)。

2026-11-16 Graphのノード説明：①原因確認・②修正と51件・③β／正式Web反映と実マウスでの35秒表示確認まで完了｜今回の全体③まで完了。source29e2d1aa／正式 `kmAn75_BlcSljfRq5IqaC`。ロック中・解除後・再ロック後の説明表示、resize後の継続、ロック中のwheel保護／離脱時の終了を確認。既存訳文115版・DB／Worker／設定を保持。既知のまとめ移動1件とiPhone実機未確認は別記。[検証・復旧](verification/GRAPH_CAPTION_20261116.md)。

2026-11-14 受入済みβ機能の正式反映：①本番監査・②固定資材／隔離試験・③backup／復元・④migration／Web・Worker切替・⑤正式URL／既存Appの受入まで完了｜今回の全体⑤まで完了。source4ccb98f5／build `fqo_VSttPZ8pGBpd4b-Ih`、会員44（039〜043追加）／知識9。既存本文・版・所有者とKG・設定を保持、βコンテンツ／品質ガイド本文は未移行。本番AppはRead12／Write16、実read_theme／新ガイド読取、Googleログイン・既存Capsule／共有版3・PC／375px・SEO確認。iPhone実機／本番編集の実書込みは未確認、ガイド本文は0版で別登録。[実測・復旧](verification/ACCEPTED_BETA_PRODUCTION_20261114.md)。

2026-11-15 運営訳文の受付上限：①原因調査・②運営経路だけの20件／時撤廃／隔離30件・③β／本番反映と既存ChatGPT Appの実ガイド読取まで完了｜今回の全体③まで完了。source `17d1dbb7`／正式build `_m89624VY6pZia_8LYV6p`。運営22件・一般21件目拒否・短時間保護／認可／固定版／再送／AI0を隔離検証。正式Appで上限nullを取得、既存訳文62版と5テーマ固定snapshot・DB／Worker／設定を保持。本番への試験訳文登録は未実施、通常の翻訳登録を再開可能。[原因・検証・反映](verification/OPERATOR_TRANSLATION_LIMITS_20261115.md)。

2026-11-15 関連テーマの本番反映：①現行監査・②正式image構築／転送照合・③本人sudoによるWeb切替と正式PC／375px確認まで完了｜今回の全体は③まで完了。source `0267d4ef`／正式build `2FcaArM19tKbeklfDHexd`。中央下部・テーマ詳細の関連アイテム直上に既存一覧を追加し、ゴジラ↔黒澤の関連と版付き遷移を確認。会員44／知識9・設定／Worker／KG・既存5テーマの固定snapshotを保持、βコンテンツ投入なし。iPhone実機未確認。3200／HTTPS βは既存buildを保持。[反映・保全・復旧](verification/THEME_RELATED_THEMES_PRODUCTION_20261115.md)。

2026-11-15 テーマ全要素の関連テーマ：①既存仕様確認・②集約と既存一覧への追加・③3200／HTTPS βのPC・375px画面確認まで完了｜今回の全体は③まで完了。全Entity・全kindのRecord・同一性対応から自テーマと重複を除き、中央下部／テーマ詳細の関連アイテム直上へ表示。見た目・3件からの開閉を再利用。関連25件・ESLint・型検査込みbuild成功。アプリ `e1646615`／build `2N-66lxS1DhXzfVk9aKYP`。PLUTO→関連テーマ構成版2の遷移成功。本番・DB・登録内容・Worker未変更、iPhone実機未確認。[検証](verification/THEME_RELATED_THEMES_20261115.md)。

2026-11-14 Graphの鍵アイコン整列：①位置ずれ確認・②右の操作列へ整列／低い枠での非重複・③3200／HTTPS βのPC・低いGraph確認まで完了｜今回は③まで完了。青枠なし・解除／再ロック維持。実装38abc2e8／953034c2、build `iRQvd9tnLyUJ-K0fNAJOa`。本番・DB・Worker未変更。[確認記録](verification/GRAPH_SCROLL_LOCK_20261114.md#続報鍵アイコンの位置を操作列へ揃える2026-11-14)。

2026-11-14 スマホのテーマGraphの細かなちらつき：①高さ変動とresize経路の確認・②スマホのGraph行をdvhからsvhへ変更・③3200／HTTPS βの寸法・倍率保持／ロック開閉確認まで完了｜今回は③まで、iPhone実機のちらつき消失は未確認。実装886006a7／build `PNCcKpZzBNECE5LUdiqHN`、本番・DB・Worker未変更。[確認範囲](verification/GRAPH_SCROLL_LOCK_20261114.md#続報スマホでスクロール中に細かくちらつく2026-11-14)。

2026-11-14 Graphの初期スクロールロック：①確認・②共通Canvasのタップ／クリック解除と再ロック・③3200／HTTPS βの本線・テーマ・共通知識確認まで完了｜今回は③まで完了。ドラッグ・長押しでは解除せず、ロック中も表示パネルは操作可。鍵の青枠なし。関連61件成功、型検査込みbuild `3xvTZ9o_BysmiAYEZelKT`、本番・DB・Worker未変更。既存テスト1件の事前不一致とiPhone実機未確認は[確認記録](verification/GRAPH_SCROLL_LOCK_20261114.md)。

2026-11-14 スマホ詳細の背景範囲／共通知識のダブル操作：①背景44pxへの縮小と展開のみの接続を確認・②全高背景／スマホだけ詳細表示・③3200／HTTPS β・320／375px背景下端とクリック閉鎖／ノードダブル操作まで完了｜今回の工程は③まで完了。142件・lint／型検査込みbuild `rwrwCczesYnR2e7iG7h25`、実装0d1c6a7e／910fc6e7。本番・DB・Worker未変更、iPhone実機未確認。[是正記録](verification/MOBILE_DETAIL_DRAWER_20261114.md#是正スマホの背景範囲と共通知識graphのダブル操作)。

2026-11-14 詳細背景の再是正：①前回hover修正の開閉指定干渉を特定・②背景色だけのルールへ分離・③3200／HTTPS βで実hover中の表示／クリック判定維持と背景クリック閉鎖まで完了｜今回の工程は③まで完了。型検査込みbuild `Q9qxCmPvLypVSsTb92iHy`、実装64474404。本番・DB・Worker未変更。[是正記録](verification/MOBILE_DETAIL_DRAWER_20261114.md#是正ホバー指定による背景の明滅と閉じる操作)。

2026-11-14 詳細の背景ホバー：①共通button:hoverの不透明色適用を特定・②背景のみ半透明維持・③3200／HTTPS β・1050pxで実hover確認まで完了｜今回の工程は③まで完了。型検査込みbuild `1DbxMWsfw88rOFMtAT3Ea`、実装23fd9fa4。本番・DB・Worker未変更。[追補](verification/MOBILE_DETAIL_DRAWER_20261114.md#続報背景ホバーの不透明化)。

2026-11-14 テーマ詳細の中間幅：①原因確認・②作品ラベル整列／1199pxまで重ね表示・③3200／HTTPS βの1050px開閉・375px／1280px・通常Graph確認まで完了｜今回の工程は③まで完了。140件・lint／型検査込みbuild `BAmgWp9_3ds32d_St3ESD`、実装f83a9fbb／18ca763c。本番・DB・Worker未変更。iPhone実機と今回のポインタ操作再実測は未確認。[追補](verification/MOBILE_DETAIL_DRAWER_20261114.md#続報中間幅の重ね表示と作品ラベルの整列)。

2026-11-14 詳細の読書位置とヘッダ：①原因再現・②テーマ選択変更の先頭復帰／bodyスクロール祖先の補修・③3200／HTTPS βで別項目0px・同一項目291px保持／ヘッダ上端保持まで完了｜今回の工程は③まで完了。139件・lint／型検査込みbuild `1SarVIGwc-ZmarbUF4G9c`、実装a1d0cb4d。本番・DB・Worker未変更、iPhone実機未確認。[追補](verification/MOBILE_DETAIL_DRAWER_20261114.md#続報別項目の読書位置とヘッダの消失を是正)。

2026-11-14 スマホ詳細サイドバー：①確認・②右重ね／スライド開閉／読書位置保持・③3200／HTTPS βのテーマ・通常Graph／320・375px／PC確認まで完了｜今回の工程は③まで完了。138件・lint／型検査込みbuild `l00r6zEWjtysdM7HKXFFq`、実装a6d793b1／重なり補修741793df。本番・DB・Worker未変更、iPhone実機未確認。[確認記録](verification/MOBILE_DETAIL_DRAWER_20261114.md)。

2026-11-14 テーマ読み物の明示編集：①設計・②選択／順序／グループ・隔離試験・③3200／HTTPS β・④既存ChatGPT Appの読取→確認専用テーマ版3→4更新→published→読戻しまで完了｜今回は④まで完了。実装fe5d9486／build `8Tu7cZwjELp3xVV8kD1PZ`、57件＋隔離33件、運営AI送信0。実PLUTO版9／黒澤版10・本番未変更。[実測・互換・App接続](verification/THEME_STORIES_EDITORIAL_20261114.md)。

2026-11-14 TOP紹介と初回表示：①確認・②左ペイン初回閉鎖／TOP紹介テーマ1〜3列グリッドと1列時3件＋追加開閉／テーマ出典の末尾配置・③3200／HTTPS βのPC・768px・375px／設定再訪確認まで完了｜今回の工程は③まで完了。関連32件・lint／型検査込みbuild `wQYMJtpyCfir5rqkZ1Z3P`、本番・DB・Worker未変更、iPhone実機未確認。[確認記録](verification/HOME_FEATURED_GRID_20261114.md)。

2026-11-14 ページ構造の是正：①確認・②documentスクロール／main内stickyサイドバー／main後続フッター／スマホタブ別位置復元・③3200／HTTPS βのPC・375px確認まで完了｜今回の工程は③まで完了。前回の中央固定枠への移動を置換。関連120件・lint／型検査込みbuild `yZvZPcr1OI72gkQgkGTHL`、本番・DB・Worker未変更、iPhone実機未確認。[確認記録](verification/PAGE_SCROLL_SIDEBARS_20261114.md)。

2026-11-14 本文とフッター：①構造確認・②中央本文／公開概要／フッターの同一スクロールと隣接一覧の冗長2ボタン削除・③3200／HTTPS βのPC・375px各タブ確認まで完了｜今回の工程は③まで完了。build `CLAOZ_9anGpPpkkqDnshz`、左右サイドバーとヘッダ保持、本番・DB・Worker未変更。iPhone実機は未確認。[確認記録](verification/FOOTER_CONTENT_FLOW_20261114.md)。

2026-11-14 スマホGraph上部の追加修正：①配置確認・②36px／44px競合の除去と操作3個の折返し防止・③3200／HTTPS βの320px・375px／設定開閉・PCラベル保持まで完了｜今回の工程は③まで完了。型検査込みbuild `bEfWGVPYifjmVbofm1SZC`、本番・DB・Worker未変更。iPhone実機は未確認。[追補](verification/THEME_PRODUCT_SCOPE_20261114.md#追加スマホgraphの上部操作)。

2026-11-14 商品表示範囲と縦揃い：①確認・②productPinsはテーマ紹介限定／全要素の関連商品取得／小カードの本文揃い・スマホ幅と末尾余白・③3200／HTTPS βのPC・375px確認まで完了｜今回の工程は③まで完了。黒澤テーマは紹介2件／関連3件、紹介外の隠し砦も詳細・購入先へ接続。対象49件・lint／型検査込みbuild `CREKObPHYlaxfVprqZQj3`、本番・登録データ・DB・Worker未変更。スマホ広告は設定タグがHTTP200・0 bytesで別残件、iPhone実機未確認。[確認記録](verification/THEME_PRODUCT_SCOPE_20261114.md)。

2026-11-13 テーマ商品導線と点表示：①確認・②試作切替撤去／Entity・関係・出来事に紐づく小カード／本文を動かさない点追加・③3200／HTTPS βのPC・375px確認まで完了｜今回の工程は③まで完了。関連42件・lint／型検査込みbuild `Axi1F1L6SkJ4KeqCYrgFr`、PLUTOカード→同じEntity詳細の商品を確認。本番・DB・Worker未変更。関係／出来事の商品はAPI／部品テスト、iPhone実機は未確認。[確認記録](verification/THEME_ITEM_LINKS_20261113.md)。

2026-11-13 本線KGのスマホ表示：①確認・②別名／翻訳の末尾移動・スマホ見出し省略／ダブルタップ詳細切替／上部アイコン整列・③3200／HTTPS βのPC・375px確認まで完了｜今回の工程は③まで完了。型検査込みbuild `dYIDFmmzI-_njQEX2a-MD`、PCモーダルと商品表示保持。既存lint違反1件とiPhone実機未確認は[確認記録](verification/MAIN_KG_MOBILE_DETAILS_20261113.md)。本番・DB・Worker・URL経路未変更。

2026-11-13 Entityの探索導線とGraph表示：①原因確認・②canonical `/explore/ID` 接続／通知・初期位置・見出し操作の整列・③3200／HTTPS βで実リンク・再読込・戻る・375pxと本線KG PLUTO確認まで完了｜今回の工程は③まで完了。関連97件・lint／型検査込みbuild `5ulPvIWTJx5_O6zW9hLxa`。本線KGを正規のKGとして保持、既存queryも有効。本番・DB・画像／商品・Worker未変更、iPhone実機は未確認。[検証と画面記録](verification/ENTITY_EXPLORATION_ROUTE_20261113.md)。

2026-11-13 関連欄の順序統一：①配置確認・②テーマ／通常GraphのEntity詳細を「関連テーマ→関連アイテム→関連知識」へ統一・③19件／型検査込みbuild／3200とHTTPS βの両経路確認まで完了｜今回の工程は③まで完了。表示位置のみ変更、本番・DB・Worker未変更。[確認記録](verification/ENTITY_PRODUCTS_20261113.md#関連欄の順序統一追補)。

2026-11-13 Entityの関連アイテム：①通常Graphの取得・表示経路漏れ確認・②共通カード接続と26件／lint／型検査込みbuild・③3200／HTTPS βのPC・375px表示確認まで完了｜今回の工程は③まで完了。PLUTOは同一Entity、テーマと同じ商品・表紙・購入URLを表示し、無関係なEntityへの混入なし。本番・登録データ・Worker未変更。iPhone実機は未確認。[実装と画面確認](verification/ENTITY_PRODUCTS_20261113.md)。

2026-11-13 βの頻発断：①公開トンネル切断の分離・②公式版固定／2系統化・③本人Wi-Fi再接続後の比較とβ代表経路まで完了｜今回の工程は③まで完了。β／外部／localhost各18/18が200、約9分の観測でトンネル再切断0。現在βは利用可能、長期安定性と切断起点は未確定。WSL単体の外向きTCP不通は別残件。本番・アプリ・DB・Worker未変更。[実測](verification/BETA_TUNNEL_RESILIENCE_20261113.md)／[構成と復帰](runbooks/BETA_TUNNEL.md)。以下は各時点の履歴。

2026-11-13 βの表示と遷移待ち：①原因確認・②修正と44件／lint／型検査込みbuild・③3200／HTTPS βのPC・375px確認まで完了｜今回の表示修正は③まで完了、残件は502の安定復旧。1.5秒以上の遷移だけヘッダー下線へ表示し、行先表示後のGraph待ちは除外。公開トンネルは既存設定で再起動後も切断再発があり、根本原因・安定復旧は未解決。build `-AuDBbULB0cVxlkJ44aOw`、本番・DB・Worker未変更。[変更・確認範囲](verification/BETA_NAVIGATION_FEEDBACK_20261113.md)。以下は各時点の履歴。

2026-11-13 β Googleログイン復旧：①invalid_codeのコード交換段階／WSL外向きTCP失敗確認・②β限定Windows通信／30件／lint／型検査込みbuild・③3200／HTTPS β反映と実Google再ログインまで完了｜今回の全体は③まで完了。既存アカウントのCapsule20件へ復帰、build `11nggcPDCgz97xTEIlW9R`。署名・PKCE等を検証し、DB migration／Worker／本番未変更。iPhone実機とWSL全体のTCP障害解消は未確認。[原因の範囲と検証](verification/BETA_GOOGLE_LOGIN_20261113.md)。以下は各時点の履歴。

2026-11-13 曖昧な発生時期の表記：①意図確認・②閲覧用日付と終端の重複整理・③3200／HTTPS βのPC・375px確認まで完了｜今回の全体は③まで完了。「1960〜1969年のどこか」へ整理し、後端は日付のみ。実期間の終了・原表記・元データ・選択操作を保持。34件・lint／型検査込みbuild成功、build `rYjPBH5oOrWZEfRu4kvYX`。本番・DB・API・Worker未変更、iPhone実機は未確認。[意図と検証](verification/TIMELINE_WINDOW_LABELS_20261113.md)。以下は各時点の履歴。

2026-11-13 年表の見出しとTOP一覧：①原因確認・②見出し／補足の主従と長い題名／種別の整列・③3200／HTTPS βのPC・375px確認まで完了｜今回の全体は③まで完了。38件・lint／型検査込みbuild成功、build `GcXmdVX6VAkl-Y5aLvgLD`。補足全文と元データ・操作を保持し、補足なし項目の高さ不変。本番・DB・API・Worker未変更、iPhone実機は未確認。[比較と実測](verification/TIMELINE_HIERARCHY_HOME_LIST_20261113.md)。以下は各時点の履歴。

2026-11-13 曖昧な時期の両端：①原因確認・②開始／終了の個別集約・③3200／HTTPS βのPC・375px確認まで完了｜今回の全体は③まで完了。PLUTOは1964だけ集約し1965-05を含む終了年の幅を保持、黒澤テーマの空の1960／1969行を解消。関連77件・ESLint／型検査込みbuild成功、build `tulpzvYDHNRIXxn5WUb9k`。固定snapshot・Worker保持、DB／AI／本番未変更。既存時刻fixture4件の不一致とiPhone実機未確認は別記。[判断と検証](verification/TIMELINE_ENDPOINT_POINTS_20261113.md)。以下は各時点の履歴。

2026-11-13 運営テーマ再試行制御：①設計・②URL別失敗制限／停止再開／競合防止・③β反映／既存App更新／実ChatGPT状態API呼び出しまで完了｜今回の全体は③まで完了。25件・既存19/39/30件・lint／型検査込みbuild成功、明示043で会員ledger44、build `oFPYWrNF4WmNDkZNEq_CX`。G07はNEA・入力版2・canRetryNow trueを照会のみ。旧8回・17時予定・公開9項目／画像／商品を保全、追加AI送信0、本番未変更。実G07の明示再試行は運営者の次操作。[設計](design/THEME_ITEM_RETRIES_20261113.md)／[検証](verification/THEME_ITEM_RETRIES_20261113.md)。以下は各時点の履歴。

2026-11-13 エピソード・豆知識の閲覧：①現状確認・②短いタイトルと本文の個別開閉・③3200／HTTPS β反映とPC／375px確認まで完了｜今回の全体は③まで完了。出典・詳細は本文末尾の小さい操作へ移し、戻る際の展開状態と初期3件／全件／閉じるを保持。26件・lint（既存warning1件）・型検査込みbuild成功、build `XV1OxH7Wf6eOlcHYLXj1U`。DB／Worker／テーマ原文／本番は未変更。[実測](verification/THEME_STORY_DISCLOSURES_20261113.md)。以下は各時点の履歴。

2026-11-13 処理中の運営テーマ項目修正：①設計・②版付き修正／履歴／競合防止・③β反映／既存App更新まで完了｜今回の全体は③まで完了。G07出典・T01/T02/D02/T03対象の修正回帰、取込39件・登録30件・今回19件、lint／型検査込みbuild成功。build `9wE99pUu9HD13hj6dKquY`、明示042で会員ledger43、既存checksum保持。既存AppのWrite14→15／Read11とamend_theme_registrationを実画面確認。実受付は変更せず照会のみ、画像／商品／公開5項目・過去利用量不変、追加AI送信0。本番未変更。[契約](design/THEME_ITEM_AMENDMENTS_20261113.md)／[検証](verification/THEME_ITEM_AMENDMENTS_20261113.md)。以下は各時点の履歴。

2026-11-13 運営テーマの誤ったAI審査接続を是正：①原因確認・②専用経路／誤接続防止・③β反映と同じ受付の保全確認まで完了｜今回の工程は③まで。作成・更新・訳文登録のAI送信を除き、原資料／参照／版／重複確認と一般投稿審査を保持。build `Or2YQ9OYCQ3RtY56T3Jey`、3200／HTTPS β・既存Appのguide／同じ受付確認。既存公開5項目・入力／画像／商品参照／過去利用量保持、今回の追加AI送信0。本番未変更。G07は403後の原資料日次上限で本日17:00 JST待ち、入力不足4項目と別残件。[原因・境界・確認範囲](verification/OPERATOR_THEME_NO_AI_20261113.md)。以下は各時点の履歴。

2026-11-13 黒澤テーマ5項目の審査復旧：①原因調査・②β限定Gemini通信と待機時の準備回数誤消費を補修・③同じ受付の5/5項目が各1回の実審査で通常公開まで完了｜今回の工程は③まで完了、テーマ全体は対象外の入力不足4項目とG07待ち。63件／lint／型検査込みbuild `U6iCFUid7NzBsoPe811rF`、3200／HTTPS β・既存Appのpublished確認。利用制限・画像／商品／入力を保持、本番未変更。[原因・保全・結果](verification/KUROSAWA_AI_REVIEW_BETA_20261113.md)。以下は各時点の履歴。

2026-11-13 黒澤テーマの原資料取得：①原因特定・②β限定通信修正・③同じ受付の通常Worker確認まで実施｜今回の工程は③まで、残りはCriterion取得制限・既存AI接続待機・別件の入力不足4項目。WSL HTTPS timeoutを既存Windows transportへ接続し、5/6項目は原資料照合通過、G07はCloudflare 403 challengeを再試行待ちへ区別。40件／lint／型検査込みbuild `DQjHhCsjCwWG7qI0Gmvdm`、3200／HTTPS βと既存App確認。受付・画像・商品・入力保持、本番未変更。[実測と残件](verification/KUROSAWA_SOURCE_FETCH_BETA_20261113.md)。以下は各時点の履歴。

2026-11-13 共通品質ガイド：①保存契約・②版／競合／再送／履歴・復元とMCP接続・③実ChatGPTの初版投入→改訂→両入口から再取得まで完了｜今回の工程は③まで。既存運営DBへMarkdownを保存し、現在はDB版2／本文v1.2。20件・lint・型検査込みbuild hvbi54GEXks7W_H8ajb1r、明示041をβへ配置。通常改訂にbuild・App再更新は不要と実確認。別の新規チャット確認のみ未実施、別呼出し・別instance読戻しは確認。本番・テーマ／商品／画像・定期実行は未変更。[保存契約](design/THEME_QUALITY_GUIDE_20261112.md)／[実測](verification/THEME_QUALITY_GUIDE_20261112.md)。以下は各時点の履歴。

2026-11-12 β Appの実会話確認：③添付2画像→商品4版→同一Theme8版のpublishedと実画面まで完了｜今回の経路確認は③まで。既存Appを5→23操作へ更新し、本人同意後の実呼出を確認。画像配信元の許可漏れを修正、旧7版と既存内容を照合保全。新規作成は統合試験済み・実ChatGPT未試験、iPhone実機未確認。最終build AhsakpwOg-tLShFzrpNFpを3200・HTTPS βへ配置、関連26件／lint／型検査込みbuild成功。本番／正式App／定期実行は未変更。PLUTO元ZIPは19/21のまま、残り2件は通常再試行待ち。[最終確認](verification/THEME_AUTHORING_COMPLETE_20261112.md#実chatgptからの添付登録同一テーマ更新最終確認)。以下は各時点の履歴。

2026-11-12 β App接続の是正：③既存Appを5→23操作へ更新・追加scopeの本人同意画面へ到達｜残りは③実ChatGPTの添付・作成・同一テーマ更新、全体は③まで。WSL外向きTCP障害のβ限定transport／自サーバーのJWKS取得経路を是正、時刻同期後に認証成功。26件・lint・型検査込みbuild uKzgYwYaCEm9IFd_ZulQNを3200・HTTPS βへ配置。本番／正式App／定期実行設定未変更。[接続修正と確認状態](verification/THEME_AUTHORING_COMPLETE_20261112.md#接続修正と既存app更新同日追補)。

2026-11-12 テーマ一式の汎用API：①保存契約・②実装／14件unit・25件統合／lint／型検査込みbuild／3200・HTTPS βの登録表示まで完了｜残りは③実ChatGPTの添付・作成・更新、全体は③まで。build `MGxwzESwlt2PfPhUEXpBn`。画像HTTP→商品3版→同一Theme7版、旧版保持とSEOを確認。実ChatGPT再接続はclient metadataの5秒timeout、旧beta Appのcompose scope接続も未了。実会話成功とは扱わず、本番未変更。[契約](design/THEME_AUTHORING_COMPLETE_20261112.md)／[実測と再開](verification/THEME_AUTHORING_COMPLETE_20261112.md)。

2026-11-12 PLUTOの画像追加：①挿絵／商品表紙の識別・②画像保存／商品2版／テーマ6版へ接続・③25件／lint／型検査込みbuild／3200・HTTPS βのPC・375px確認まで完了｜今回の画像対応は③まで完了、ZIP全体は19/21で残り2件。テーマ挿絵と表紙を分離し、旧商品1版／テーマ5版を保持。build `lNE9NWMjOVCeYB9Q43Mn8`。本番・既存Worker設定未変更、実ChatGPT MCPアップロード／iPhone実機未確認。[画像・表示の確認結果](verification/PLUTO_THEME_BETA_20261112.md#利用者提供の挿絵と商品表紙を追加2026-11-12)。

2026-11-12 PLUTOの商品追加：①正式商品名／ASIN／小学館ビッグコミックス1〜8巻セットを確認、②漫画Entityとテーマ構成版5へ商品1版を接続、③5件／lint／型検査込みbuild／3200・HTTPS βのPC・375px確認まで完了｜商品追加の3工程は③まで完了、ZIP全体は19/21で残り2件。原典・舞台・アニメの商品取得は0件。商品画像なし、添付挿絵の流用なし。未確認言語・価格・在庫は表示せず、build `bh5OFa1t0enGDJHs8Vg_M`。G05／N05の次回は11月13日17時JST、WSL外向き通信の残障害と本番未変更を保持。[商品照合・確認結果](verification/PLUTO_THEME_BETA_20261112.md#商品の追加指定を反映2026-11-12)。

2026-11-12 PC再起動後の復帰追補：②DBの公開port・β設定を引き継いだWeb／5 Worker・正式API向けPC 2 Workerを復帰、③HTTPS βのPLUTO構成版4が200・本文ありまで確認｜残りはWSLの外向きTCP timeout、今回の工程は③までで完全復帰は未完了。Docker13 containerを通常再起動後に保全復帰。Codex holdと定期収集taskを止めた状態でも外向き通信は未復旧。データ初期化・本番配置変更なし。[実測・残件](verification/PC_RESTART_RECOVERY_20261112.md#WinNat操作後の復帰と残件)。

2026-11-12 PC再起動後の復帰：①Docker・DB・Kev・既存build／HTTPS β TOP確認、②正式API向けPC Worker 2本を復帰｜残りはWinNatの本人管理者操作とβ DB／5 Worker／テーマ確認｜今回の工程は③まで、復帰全体は未完了。Windows除外範囲に55476番が重なりβ知識DBへ接続不可。データ削除・再build・本番配置変更なし。[確認・再開](verification/PC_RESTART_RECOVERY_20261112.md)。

2026-11-12 PLUTOテーマのβ登録：①既存原本・公式資料照合、②19/21件を構成版4へ反映、③37件／lint／型検査込みbuild／3200・HTTPS βのPC・375px確認まで完了｜今回の3工程は③まで、残りは未公開2件の通常再試行・同テーマへの追加と確認1バッチ目安。G05制作協力・N05原作の読み解き方は項目単位の日次再試行上限で17:00 JST以降待ち、依頼全体は未完了。7年表・4制作秘話・8関係、9 Entity・12資料断面。build `2NAbX7Dbm5DrL_ZkbEdNL`。商品は未確認の草稿を保持し未掲載。実ChatGPT MCP authoring／iPhone実機未確認、本番未変更。[登録結果・再開条件](verification/PLUTO_THEME_BETA_20261112.md)。以下は各時点の履歴。

2026-11-12 関係図切替のhover残留を是正：①375pxで開閉両方が同じhover色になる現象を再現・②実際のpressed状態に背景色を固定・③型検査込みbuild／3200・HTTPS βの開閉とキーボードfocus確認まで完了｜今回の3工程は③まで完了。build `gbL2f6WfuM6VNJUUgIj0E`。フォーカスを外さずに閉状態が透明へ変わることを確認。iPhone実機未確認、本番未変更。[追補](verification/TIMELINE_MOBILE_FLOW_20261112.md#追補関係図切替のhover残留)。以下は各時点の履歴。

2026-11-12 年表のスマホスクロールと切替表示：①原因確認・②表示中の切替ボタンの枠線除去／スマホ年表の内部スクロール廃止・③29件／型検査込みbuild／3200・HTTPS β確認まで完了｜今回の3工程は③まで完了。build `5cu00eE5yfDRZsKMz5pSS`。青枠はfocusではなく共通のpressedスタイル。PCの分割表示・キーボードfocusを保持し、375／320pxで年表全体をページとスクロール、工程展開から関係図まで連続移動を確認。iPhone実機は未確認、本番未変更。[変更・実測](verification/TIMELINE_MOBILE_FLOW_20261112.md)。以下は各時点の履歴。

2026-11-12 探索・保存画面の追加修正：①問題の確認・②モーダル／右ペインの操作軸、検索ペインの初期復元、検索を閉じた際の不要なテーマ再取得、MyCapsules行、スマホGraph操作の修正・③最終build／3200・HTTPS βへの配置まで完了、配置後の確認中｜今回の3工程は③まで、残りは統合担当による確認集約とcommit／push。build `71B76u1_TNjtEdzMa-twt` のβでEntity操作5行の整列、別名・翻訳の開閉、PC／375pxの横溢れなしを実CSSで確認。個別テスト・CSS注入プレビューとは区別する。修正後iPhone実機とデザイン受入は未了、本番未変更。[今回バッチの範囲と確認状態](verification/EXPLORER_DESIGN_UNIFICATION_20261111.md#探索保存画面の追加修正2026-11-12配置後確認中)。以下は各時点の履歴。

2026-11-12 探索画面全体の追加調整：①再点検・②共通一覧／左右ペイン／翻訳欄／導入の整理・③65件／型検査込みbuild／3200・HTTPS βの代表操作確認まで完了｜今回の3工程は③まで完了、修正後iPhone実機と利用者によるデザイン受入は未了。本番未反映。最終build `IRVfi_FfrRw4BKluJ5gqI`。一覧の全件表示／閉じる・独立スクロール廃止・テーマ初期概要と商品欄・左ペイン再表示・pointer／keyboard focus・翻訳の閲覧と生成の分離を確認。[追加対応と確認範囲](verification/EXPLORER_DESIGN_UNIFICATION_20261111.md)。

2026-11-11 探索画面全体のデザイン調整：①TOP・通常Graph・テーマ・左右ペインの点検、②共通の文字階層／余白／PCの幅配分・スマホの配置を調整、③35件・型検査込みbuild・3200／HTTPS βの表示と開閉・復帰を確認まで完了｜今回の3工程は完了、修正後iPhone実機は未確認。本番未変更、デザイン採用は利用者の評価と区別する。build `Qr-J_OAO8Ip83tj0iW0OY`。[変更・画面・確認範囲](verification/EXPLORER_DESIGN_UNIFICATION_20261111.md)。

2026-11-11 テーマ情報と閉じる操作：①リンクの期待と本文のずれ・閉じられない条件を確認、②既存の出来事／背景を「エピソード・豆知識」から直接開く／一覧を3件に戻す／概要の閉じた状態を保持、③20件・build・3200／HTTPS βのPC・スマホ幅・日英の往復まで完了｜今回の3工程は完了、修正後iPhone実機は未確認。テーマのデータ形式・登録項目は増やさず、本番未変更。全体デザインの合格とは区別する。[変更・確認範囲](verification/THEME_READING_GUIDE_20261111.md)。

2026-11-11 スマホTOPの配置整理：①実機写真と375px測定・②短い導入／PLUTOの人物と役割を同じ行／紹介テーマの文字幅を確保・③6件・build・3200／HTTPS βの表示と導線確認まで完了｜今回の3工程は完了、修正後iPhone実機は未確認。375pxで導入258→194px・PLUTO392→185px・紹介タイトル幅70→192px。PC・本番未変更。既存E2Eは探索復帰後のフッター言語切替で停止し未完走として記録。[確認範囲](verification/THEME_READING_GUIDE_20261111.md)。

2026-11-11 下部背景の解釈を是正：①楕円の背後のベタ塗りと境界を確認・②本文を背後へ延ばし下端へ濃くなるfade／フッター前の重複余白を除去・③build／3200・HTTPS βの明暗・切替・末尾導線確認まで完了｜今回の3工程は完了、修正後iPhone実機は未確認。PC・本番未変更。[確認範囲](verification/THEME_READING_GUIDE_20261111.md)。

2026-11-11 下部ナビの背景調整：①現状確認・②半透明グラデーション／ぼかし・③build／3200・HTTPS βの明暗・切替確認まで完了｜今回の3工程は完了、iPhone実機の最終評価は未了。外枠と選択背景の配色を調整し、寸法・安全領域・PC・本番は維持。[確認範囲](verification/THEME_READING_GUIDE_20261111.md)。

2026-11-11 スマホ下部ナビ試作：①配置確認・②楕円型で下端へ移設・③48件／型検査込みbuild／3200・HTTPS βの切替・重なり確認まで完了｜今回の3工程は完了、iPhone実機の修正後評価は未了。検索・Home／Graph・詳細の既存操作を維持し、本文とフッターにバー分の領域を確保。PC・本番未変更。既存mobile-shell E2Eは初期アカウントfixtureの照合で停止し未完走、実画面の対象経路は別途確認。[確認範囲](verification/THEME_READING_GUIDE_20261111.md)。

2026-11-11 子の工程表示：①開閉と余白を確認・②親に続く開閉領域／実名と件数／220ms両方向アニメーション／重複名の整理・③48件／型検査込みbuild／3200・HTTPS β確認まで完了｜今回の3工程は完了、iPhone実機の最終評価は未了。日付配置は維持。説明は線の見方へ、時刻系・概数は工程内に保持。キーボード・reduced motion・追跡切替での名前保持を確認。本番未変更。[変更と確認範囲](verification/THEME_READING_GUIDE_20261111.md)。

2026-11-11 スマホ年表の日付所属を是正：①独立日付の前案を撤回・②日付と主文を同じ記録の操作／選択範囲へ統合・③48件／型検査込みbuild／3200・HTTPS β確認まで完了｜今回の3工程は完了、修正後iPhoneの評価は未了。日付と主文2px、点と日付を同じ行へ、期間は開始〜終了を主文前へ統合。PC・時期の意味は維持。本番未変更。[前案の問題と是正](verification/THEME_READING_GUIDE_20261111.md)。

2026-11-11 スマホ年表の配置比較：①切貼り案と現状を照合・②日付を本文上へ移し左列を開放・③39件／型検査込みbuild／3200・HTTPS β確認まで完了｜今回の3工程は完了、iPhone実機の修正後評価は未了。375pxで本文を61px左へ・幅218→279px、全8マークと期間両端の接続を保持。PCは左日付列を継続、本番未変更。[比較・確認範囲](verification/THEME_READING_GUIDE_20261111.md)。

2026-11-11 商品欄の配置是正：①実機写真とCSSを照合・②商品名の共通余白／正式名の位置／狭幅画像と見出し配置を修正・③3件／型検査込みbuild／3200・HTTPS β確認まで完了｜今回の3工程は完了、iPhone実機の修正後確認は未了。375pxでカード325→235px、画像128→96px、本文サイズと購入・広告表記を保持。調査パネルは撤去。本番未変更。[実測・確認範囲](verification/THEME_READING_GUIDE_20261111.md)。

2026-11-11 iPhone実機値による全体配置：①3ブラウザの実測確認・②導入と年表の補助行を調整・③17件／型検査込みbuild／3200・HTTPS β確認まで完了｜今回の3工程は完了、修正後のiPhone実機確認は未了。幅375・可視高606〜664pxを基準へ改め、文字拡大が原因とは扱わない。導入179→137px・年表開始470→426px、全文への入口と文字サイズを保持。本番未変更、全体デザインの合格とは区別する。[実測と確認範囲](verification/THEME_READING_GUIDE_20261111.md)。

2026-11-11 iPhone全体差の再調査：①βで明示時だけ出す実機計測・補正比較を準備、実機値待ち｜残りは①原因特定・②修正・③β確認まで。商品欄の修正と全体差の解消を混同しない。通常閲覧と本番には計測欄を出さず、文字補正の一律抑止は未実施。[経緯と計測](verification/THEME_READING_GUIDE_20261111.md)。

2026-11-11 iPhone差への配置修正：①条件の切り分け・②狭い商品欄の本文幅と地域選択の統一・③3件／型検査込みbuild／3200・HTTPS βの確認まで完了｜今回の3工程は完了、iPhone実機の最終確認は未了。375pxの本文143→281px、画像128px維持、文字拡大時も横溢れなし。PC横並びと購入リンクを保持。本番未変更。[確認範囲](verification/THEME_READING_GUIDE_20261111.md)。

2026-11-11 右ペインの解説一覧：①現状確認・②枠付きボタン混入と列配置の修正・③17件／型検査込みbuild／3200・HTTPS βの実画面確認まで完了｜今回の3工程は完了、全体デザインの合格とは扱わない。本番未反映。解説の番号・主文・矢印を固定列へ揃え、PC／390pxで出典3→12→3と解説からの復帰を確認。[変更・検証](verification/THEME_READING_GUIDE_20261111.md)。

2026-11-11 テーマ閲覧：ノードの説明・詳細欄・出典の整列を3200とHTTPS βで確認｜今回の確認先はβまで。本番未反映。Webbの6ノードに日英の短い説明を用意し、グラフのホバーと詳細冒頭で共用。1500pxでホバー、390pxでタップ→詳細、両幅で出典の展開・折り畳みと復帰を確認（iOS実機未確認）。関連テーマは初期一覧が届いたときは即時表示、取得できない場合は読み込み表示後に取得する。

2026-11-11 テーマ閲覧：年表の出典行と詳細の重複を整理し、関連商品の画像付き入口を比較試作。実装・3200・HTTPS β確認まで完了｜今回はβ比較まで。本番未変更。Webbの閲覧URLへ `?itemEntry=1` を付けると導入に入口を追加。390／1500／1920pxで画像・商品欄・閲覧への復帰と横溢れなしを確認。

2026-11-10 容量整理・復帰完了：①不要物調査・②cache整理・③本人の手動圧縮後、既存12 container／β5 Worker／正式API向けPC2 Workerを復帰確認｜今回の③まで完了。VHD合計約99.4 GiB縮小、C空き約107.7 GiB。3200／HTTPS βのTOP・同じテーマが200、既存build継続・本番未変更。次回はWSLを使うCodexも終了してからWindows側で圧縮する。[実測・注意点](verification/DEV_STORAGE_COMPACTION_20261110.md)。

2026-11-10 商品カード・運営画像API：①確認・②実装・③3200／HTTPS βの登録・表示確認まで完了｜今回の3工程は完了、本番未変更｜48テスト・型検査込みbuild、PC／390／320px・日英・画像各比率／失敗時を確認。HTTPファイル→画像ID→商品版→テーマ版→購入リンク、旧版・Capsule／共有・未参照GCを実測。β build zOd5nbdXYX3d0CrC9Mg14。実ChatGPT新ツール取得・Creators接続は未確認、地域A/Bは比較案として保持。[設計とAPI](design/PRODUCT_CARDS_OPERATOR_IMAGES_20261110.md)／[画面・実測・制約](verification/PRODUCT_CARDS_OPERATOR_IMAGES_20261110.md)。

2026-11-10 圧縮手順の是正：③初回はWorker終了待ちで停止前に中断｜3分待機を廃止しWSL停止直後のDiskPartと工程別の復帰へ修正、6項目確認｜残りは③管理者実行と復帰確認、今回は③まで。本番未変更。[実測・再開](verification/DEV_STORAGE_COMPACTION_20261110.md)。

2026-11-10 開発PC容量整理：①調査・②不要cache整理完了｜残りは③管理者によるWSL／Docker圧縮と復帰確認｜今回は③まで、本番未変更。[実測・実行手順](verification/DEV_STORAGE_COMPACTION_20261110.md)。

2026-11-10 テーマ詳細の再整理：②読み順・出典・解説からの戻りと重複余白を是正し、③3200／HTTPS βへ配置｜最終の余白修正版の実画面確認はツールの起動パス障害で未了｜今回の工程は③まで、本番未変更。app36c244b4／build JdHoCpoWRBOXmGG1awuil。PC／390px／320px日英の往復は直前buildで確認、30件・lint・型検査込みbuild成功。[確認範囲と未了](verification/THEME_READING_REFRESH_BETA_20261110.md)。

2026-11-10 β接続復旧：①障害確認・②Docker／WSLと既存サービス復帰・③同じHTTPSテーマURLと390px表示を確認｜今回の復旧工程は③まで。本番・UI buildは未変更。[復旧記録](verification/BETA_RECOVERY_20261110.md)。

2026-11-10 テーマ閲覧の追加是正：③年表バッジ撤去・初期3件と左余白・挿絵による導入を3200／HTTPS βへ反映し、PC／390px／320px・日英を確認｜追加修正の技術工程は③まで、本番未変更｜全体デザインの合格・採用とは区別する。app f6c92274／build yBSq7WA2LKbpeks4fN_hQ。[実測と残る制約](verification/THEME_READING_REFRESH_BETA_20261110.md)。

2026-11-10 テーマ閲覧の一覧・左余白：②重複一覧の統合／初期3件／共通の章と23pxの左余白／年表種別バッジ整理を実装し、③検証中｜残りは③3200／HTTPS βの実表示と記録｜今回は③まで、本番未変更。全体デザインの採用・完成とは区別する。

2026-11-10 テーマ閲覧の言葉の是正：②関連する種類・実際の名前を使う案内へ修正し検証、③反映準備中｜残りは③3200／HTTPS β確認と記録｜今回は③まで、本番未変更。元の全体デザインの採用を意味しない。

2026-11-10 テーマ閲覧の追加是正：②年表の背景行を撤去・詳細の章と段落規則を統一し、③検証中｜残りは③3200／HTTPS β確認と記録｜今回は③まで、本番未変更。見た目の完成・採用とは扱わない。

2026-11-10 テーマ閲覧の受入是正：①参考画像・MDとの不足照合、②修正中｜残りは②解説と表示の接続・③実画面比較／3200／HTTPS β反映｜今回は③まで、本番未変更。前2回の「完了／残作業なし」は参考画像の視覚的到達を確認できておらず撤回。検証成功とデザインの受入を分ける。

2026-11-10 テーマ閲覧の追調整（完成扱いを撤回）：①原因確認・②密度と階層の調整・③検証／3200／HTTPS β反映の技術作業を実施｜参考画像に対する視覚・読書体験の不足あり｜今回は③まで、本番未変更。app 0e9776da／β t5JBnVwJ-LNI-dyBki84N。先頭4件197〜231→88〜130px、37テスト・lint・型検査込みbuild、PC／390px日英の出典往復と320pxを確認。[実測](verification/THEME_READING_REFRESH_BETA_20261110.md)。

2026-11-10 テーマ閲覧UI・SEO（完成扱いを撤回）：①仕様照合・②実装と実内容・③検証／3200／HTTPS β反映の技術作業を実施｜当初依頼の視覚・読書体験に不足があり再修正｜今回は③まで。app aa0d6009、β build w9CfEe6fPaVJhsJ0L6Whn。日英・390／320／1024px、出典／概要の往復、実画像OGと初回HTML・公開境界を確認。商品API資格・OneLink実接続は未確認、配置A/Bは比較試作。本番未変更。[設計](design/THEME_READING_REFRESH_20261110.md)／[検証・制約](verification/THEME_READING_REFRESH_BETA_20261110.md)。

2026-11-09 多言語表示の横断是正：①原因確認・②修正／検証・③3200／HTTPS β／正式反映と実画面確認まで完了｜今回の残作業なし｜今回は③まで。app39a84f4e、β lVThmoAMxlkrjkNqtWTne、正式7EFviEW9P6SUyGSaqGPRm。TOP／検索／探索候補／Graph／詳細の欧文名、同一原文の構成版8の英訳継続、PC／390pxと言語切替を確認。DB・Worker・設定・KG不変。訳文未登録データと全画面監査の未実施は区別する。[実測・制約](verification/MULTILINGUAL_DISPLAY_20261109.md)／[契約](design/MULTILINGUAL_DISPLAY_COVERAGE.md)。

2026-11-09 翻訳欄のスマホ表示是正：①原因確認・②修正／β確認・③正式反映と画面確認まで完了｜今回の表示修正は残作業なし｜工程は③まで。app9d39f7d2、β kmG5WncQ4B_AyPgirQCqe、正式 f-Ryn5yWRD-CNjoPfInPS。正式390pxでcheckbox16px／文章高さ41px、PCとチェック操作を確認。DB／Worker更新なし。既存の依頼状況取得エラーは別記。[完了結果・制約](verification/TRANSLATION_CONSENT_LAYOUT_20261109.md)。

2026-11-09 翻訳欄のスマホ表示：①原因確認・②修正／実画面・両buildを完了、③3200／HTTPS βへ反映・本番資材転送照合済み｜残りは③本番切替・正式確認｜今回は③まで。app9d39f7d2、β kmG5WncQ4B_AyPgirQCqe、正式候補 f-Ryn5yWRD-CNjoPfInPS。チェック幅301→16px、文章高さ571→41pxを確認。[検証・再開](verification/TRANSLATION_CONSENT_LAYOUT_20261109.md)。

2026-11-09 翻訳欄のスマホ表示：①原因確認完了・②局所修正とbuild／画面確認中｜残りは②確認・③各環境反映｜今回は③まで。チェックボックスへの幅100%継承を局所修正し、本文を通常の横書きへ戻す。[検証・反映](verification/TRANSLATION_CONSENT_LAYOUT_20261109.md)。

2026-11-09 運営APIのシステム投入是正：①確認・②実装／β・③正式補修／受入まで完了｜残作業なし｜今回の工程は③まで。app a9f2deaa、β ayda-KKHQdO56T_QdP8ju、正式 XLE-FT07_ebW1CI2ERHw7。43受付の誤帰属を補修し42公開creditを除去。原本・訳文・私有owner・最新Theme版8／旧版6を保持。正式画面、16公開訳文、同一受付再送とbackup復号を確認。[完了結果](verification/OPERATOR_API_SYSTEM_INTAKE_20261109.md)。以下は各時点の履歴。

2026-11-09 運営API是正：③初回切替は保全確認SQLで停止・補修開始前に従来版へ復帰。確認処理を表単位・省メモリへ修正し86＋29表で検証、r2資材を転送照合済み｜残りは③再実行・既存分の是正・正式確認｜全体は③まで。app／imageはa9f2deaaのまま。[失敗・修正・再開](verification/OPERATOR_API_SYSTEM_INTAKE_20261109.md)。

2026-11-09 運営APIのシステム投入是正：①露出確認・②実装／37件とβ確認を完了｜③本番資材転送・照合済み、sudo切替／既存分補修・正式確認が残る｜今回の工程は③まで。app a9f2deaa、β ayda-KKHQdO56T_QdP8ju、正式候補 XLE-FT07_ebW1CI2ERHw7。システム投入を個人の公開帰属・活動・未読から分離し、一般投稿の記名／匿名を保持。本番は旧a5b82aaeで是正前。[検証・再開](verification/OPERATOR_API_SYSTEM_INTAKE_20261109.md)。以下は各時点の履歴。

2026-11-09 年表の文章の英訳是正：①不足整理・②実装／検証・③全環境反映と9訳文の通常公開・正式PC／390px確認まで完了｜今回の3工程は完了。app a5b82aae、β 1ZiD7iwB_PfTU1c2DCBLR、正式 vdygDVSqogk2drMutfW3U。見出し・時期ラベル・詳細補足を訳文へ接続し、正式Theme版6と原本snapshotを保持。会員39／知識9 migration・設定・KGは不変、切替手順補修6270664b。[完了結果・制約](verification/TIMELINE_TEXT_TRANSLATIONS_20261109.md)。以下は各時点の履歴。

2026-11-09 年表UI英語是正：①漏れ確認・②実装／59件と両build・③全環境反映と正式Duration／Same day・390px／PC確認まで完了｜今回の3工程は完了。app 7e0030a6、β rxaLFSX_EqnMFhQ635Iav、正式 KueewANztR3-wx0mBDHhb。会員39／知識9・Worker・設定は保持。入力された期間名等の訳文対象不足と、読込中／補助ラベルの別の漏れは残件として記録。[検証と制約](verification/TIMELINE_UI_LOCALE_20261109.md)。以下は各時点の履歴。

2026-11-09 年表UI英語是正：①漏れ確認・②実装／59件と両build・③localhost／HTTPS βの英語と390px／PC確認まで完了｜残りは③正式Web切替・正式確認｜今回の工程は3まで。app 7e0030a6、β rxaLFSX_EqnMFhQ635Iav、正式候補 KueewANztR3-wx0mBDHhb。固定UIを修正し、作者が入力した期間名等の翻訳対象不足は別記。本番は旧buildで、sudo本人入力待ち。DB／Worker変更なし。[検証と再開](verification/TIMELINE_UI_LOCALE_20261109.md)。以下は各時点の履歴。

2026-11-09 テーマ表示是正：①不足確認・②実装／34件と両build・③全環境反映と正式英訳／390px・PC確認まで完了｜残作業なし｜今回の工程は3まで。app bbd9503c、β TsVq7vQb6n5X9cGPCLM3o、正式 S36Jte03E0skpM32EgDrk。TOP／一覧／詳細の公開訳文接続とスマホの見出し幅を修正。DB・Worker変更なし。[検証・結果](verification/THEME_LOCALE_MOBILE_20261109.md)。以下は各時点の履歴。

2026-11-09 ChatGPT訳文API是正：①不足照合・②実装／17件と両build・③全環境反映と同じAppからの公開確認まで完了｜残作業なし｜今回の工程は3まで。app bc486903、β B4MiXUlaSU-rC5jeP2a1h、正式 RWsvoeFimf3i8iA3_oAfH。既存ChatからWebb構成版6の英訳タイトルを登録・公開し、正式英語表示と日本語原文／固定12記録・4対象・7資料の保持を確認。追加移行・Worker／OS更新なし。[実測・制約](verification/KNOWLEDGE_CHATGPT_TRANSLATIONS_20261109.md)。以下は各時点の履歴。

2026-11-09年月日の点／範囲是正：①原因照合・②4例と38件検証・③全環境反映と正式実画面確認まで完了｜残作業なし｜今回の工程は3まで。app 9edea51a、正式build N8Bl5w9EhBsWobty5fc7G、β build NryL0r9D2f-0_C79h2o9g。原本を保ち7点・1実期間を確認。[実測と制約](verification/TIMELINE_COARSE_POINTS_20261109.md)。

2026-11-08テーマ更新是正：①不足照合・②実装検証・③接続確認／全環境反映を完了｜残作業なし｜今回の工程は3まで。app a2712fc6、正式build jGYRGPYTKRpa4o6BWC8cr、β build 5XPEJUNPcGXW1WRVI4TlF、会員39／知識9。同じChatから構成版3→4→5の説明更新・復元、旧版・資料URLの保持を確認。収集計画や運営画面操作は不要。[実測と制約](verification/KNOWLEDGE_CHATGPT_THEME_UPDATES_20261108.md)。以下は各時点の履歴。

2026-11-08追加是正：ChatGPTからのテーマ更新。現状照合完了・実装中｜残りは実装検証と接続確認・反映｜今回の工程は3（不足照合／実装／接続確認・反映）。新規作成だけで更新を含めて完了とした不足を是正。収集計画や運営画面操作を直接更新の前提にしない。[更新契約](design/KNOWLEDGE_CHATGPT_THEME_REGISTRATION.md)。以下は各時点の履歴。

2026-11-08追加改善：**紹介テーマの運営管理をlocalhost／HTTPS β／正式サイトで確認・完了｜残作業なし｜今回はこの機能まで**。[設計](design/FEATURED_THEMES_OPERATIONS.md)／[検証と反映状態](verification/FEATURED_THEMES_OPERATIONS_20261108.md)。R1〜R6の完了を取り消すものではない。

2026-11-08最終確認：R6b完了。正式アプリ受入に加え、TCP修正kernel 6.8.0-149-genericとCaddy公式2.11.9の実稼働、正式HTTPS／HTTP2・PG／Neo4j読取・3 Worker、既存TLS証明書／設定とbackup復号を確認。Ubuntu診断の標準・ESM security更新は0件。R1〜R6で合意した本運用初版を公開・確認済みとする。別プロジェクトeBay監視unitの20:06失敗は未変更・別記。[Linux補修実測](verification/LINUX_SECURITY_R6_20261108.md)／[Caddy最終確認](verification/CADDY_SECURITY_R6_20261108.md)。以下は各時点の履歴。

2026-11-08 R6b完了：同じChatGPT会話・予定から正式APIへの継続配送と2関係の通常公開、Theme構成版3、独自編集を保ったCapsule取込・保存・同じURLへの共有反映を確認。R1〜R6で合意した本運用初版の構築・β統合・正式反映を区切る。app14542c72／正式build wFBq24bSaSp0W-_ZOFaXr、会員37／知識9。今回のWeb／DB／image変更なし。[最終実測と制約](verification/KNOWLEDGE_PRODUCTION_R6B_20261108.md#送信許可後の継続配送と正式受入を完了)。以下は各時点の履歴。

2026-11-08 R6b：正式Theme初回公開・同じChatGPT予定の本番切替・NASA3資料の観測を確認。Capsuleは正式Themeから保存／関係図編集→年表反映／破棄／再訪／共有とOGPまで実測。継続2項目の配送はChatGPTの送信承認待ちで、receipt・Theme追記は未確認。残りはこの配送と通常公開の確認。R6全体は未完了。[実測と再開点](verification/KNOWLEDGE_PRODUCTION_R6B_20261108.md)。以下は各時点の履歴。

2026-11-08 R6b：Worker設定補修後、同じChatGPT会話から正式Themeの構成版1を公開（期間・背景2件、関係2件は要修正）。同じ既存予定を正式Appへ切替・保存し、正式計画のclaim／資料探索まで確認。残りは継続配送・通常公開と正式Theme／Capsuleの受入確認。R6全体は未完了。[実測](verification/KNOWLEDGE_PRODUCTION_R6B_20261108.md)。以下は各時点の履歴。

2026-11-08 R6b：Workerの運営判定3設定を正式適用。実機の資格／有効会員／capabilityはすべてtrue、Web／DB／imageは不変。同じChatGPT会話で本番テーマの再登録を開始した。残りは通常確認後の公開・同じ予定の本番切替・正式テーマ利用。R6全体は未完了。[実測](verification/KNOWLEDGE_PRODUCTION_R6B_20261108.md)。以下は各時点の履歴。

2026-11-08 R6b：本番MCP本人同意と同じChatGPT会話からの実受付を確認。Worker用の最小環境に既存の運営判定3設定がなく、受付は公開前に取消になった。Web権限は正常。3設定だけを揃える構成差分と実imageの判定3例・保全3テストを確認し、Workerのみの補修を準備中。取消済み受付は保持し、再登録・正式受入を残す。R6全体は未完了。[実測と残り](verification/KNOWLEDGE_PRODUCTION_R6B_20261108.md)。以下は各時点の履歴。

2026-11-08 R6b：補修版app14542c72／正式build wFBq24bSaSp0W-_ZOFaXrを正式VPSへ反映。最新backupの別DB復元84→85表・会員37／知識9・旧行／所有者・再実行不変に成功し、暗号化backupをPCで復号／dump hash照合した。正式URLのmetadataでテーマ作成scopeを確認。βは同app・build J8c0xCK92ByIAFgkz3nbx。**残りはChatGPTの本番接続同意・同じ会話からの実登録と正式探索確認**。Chrome再起動後に操作が復旧し、正式MCPフォームのCIMD・2権限・継続接続scopeを確認。本人の作成／OAuth同意待ち。R6b全体は未完了。[実測と再開](verification/KNOWLEDGE_PRODUCTION_R6B_20261108.md)。以下は各時点の履歴。

2026-11-08 R6b切替前：PC helperがguard配下で/dev/ttyを開けず終了。SSH／sudo／本番変更は未実行。標準入出力継承＋遠隔PTYへ修正し、実SSHの非特権probeで制御端末なし・継承端末・非表示入力を確認。本番資材は027f89bf／Sf6Myn-qsOSMt8bnqxpE9のまま。修正版helperのsudo切替・正式確認待ち。[詳細](verification/KNOWLEDGE_PRODUCTION_R6A_20261108.md#r6b切替前の端末修正)。

2026-11-08 R6a：実物backupの分離復元（34→84表、会員36件）・再実行・PCでの復号／hash照合まで成功。Linuxのsecurity追加候補0を確認。正式資材app027f89bf／build Sf6Myn-qsOSMt8bnqxpE9と設定・切替scriptを準備。3200／HTTPS βは同source・webpack build RTmRnpoWCYnN5rgv2CLlz、実Google・PC／390px確認済み。β100回／日へ切替し台帳維持。本番は旧版、R6bのsudo切替・正式確認待ち。[実測・残り](verification/KNOWLEDGE_PRODUCTION_R6A_20261108.md#r6aの最終資材切替待ち)。以下は各時点の履歴。

2026-11-08 本番監査受領：旧Web 3a533256、会員000〜019のchecksum一致を確認し、追加020〜035の16件と知識001〜009を確定。snapshot backup・分離復元／再実行の準備資材を転送・照合済み、本人のsudo実行待ち。一般提供の案内をapp 027f89bfへ追加し、beta／正式buildを準備中。本番DB／Web／OSは未更新。[実測・残件](verification/KNOWLEDGE_PRODUCTION_R6A_20261108.md#本番監査の受領と実物復元の準備)。以下は各時点の履歴。

2026-11-08 本人回答後：本番300回・β100回の配分を確定し、月次・token・送信速度も同じ共通枠へ収まる候補設定をschema検査済み。正式起動前にβから切替し、既存台帳を保持する。監査の初回実行はSSH認証前に切断したため、接続再利用の監査helperを準備・無権限check済み。本番監査結果・Linux／実機移行・正式切替はまだ未完了。[更新と再開](verification/KNOWLEDGE_PRODUCTION_R6A_20261108.md#本人回答後利用量確定と監査の再試行)。

2026-11-08 R6a：正式公開の準備中。本番のDB・Web・OSは未更新。依存ライブラリのadvisory対応とDocker同梱漏れを修正し、3200／HTTPS βへapp `999df702`／build `GKCLvKsSR-vkRGVFw_sJ5`を反映。正式候補imageは固定 `12273b17`／build `4HA4J9PvlJxJdsWuxlIBA`で、空DB移行・再実行・初回投影・standalone HTTPを確認。VPSには資材転送のみ。管理者監査とAI一般提供条件／β・本番の利用量配分を待つ。[検証・残件・再開](verification/KNOWLEDGE_PRODUCTION_R6A_20261108.md)。以下は各時点の履歴。

2026-11-08 R5：R5a（利用接続）・b（復元／publisher）の統合確認を完了。初版の機能実装＋β統合検証を区切る。app `48ab1d7f`／build `EOtr5ZgylN49Vxbsuv22i`、main／3200／HTTPS βへ反映。原文／訳文／版の表示整理、公開停止した訳文の共有閲覧制限、公開訳のGraph／年表接続、古い固定版からの選び直し、JSONB項目順による根拠追加の受付誤判定を修正。126件・型検査込みbuild、実Googleの共有2→3・旧版コメント・停止、別DB復元とpublisher障害／rebuildを確認。追加migrationなし・16設定保全・本番未変更。 [検証・残件・再開](verification/KNOWLEDGE_INTEGRATION_R5_20261108.md)。以下は各時点の履歴。

2026-11-08 R4b完了・R4完了：時刻・原資料の時期表記・周期／定性・複数時期・特定時期への子軸入力、旧KGを含む翻訳入口、Theme原文／訳文のCapsule固定保存と明示比較を接続。app `037ee63e`／build `QqlZmk4g9xc1ZmjOk7vXl`、main／3200／HTTPS βへ反映。対象104件・型検査込みbuild・実Googleの保存／訳文公開／取込／再訪とPC／390pxを確認。追加migrationなし、16のprivate設定を保持。R5の統合受入と正式反映R6は残る。 [検証・制約・次回](verification/KNOWLEDGE_USAGE_R4B_20261108.md)。以下は各時点の履歴。

2026-11-08 R3b是正完了：専用の同じChatGPT会話からAPI直送し、最終existing（既存知識の再利用）まで確認。試験計画を停止し、通常予定を毎時20分・Asia/Tokyoで有効化、次回2:20。app 622d3f01／build r4belbBgIV9Xa7l4mw25uをmain／3200／HTTPS βで継続。Codex収集予定はPAUSED、正式VPSは未変更。 [実測・未確認・再開](verification/KNOWLEDGE_CHATGPT_SCHEDULED_20261108.md)。以下は各時点の履歴。

2026-11-08 API接続完了：本人のWindows時刻同期後、ChatGPTのtoken発行200と収集5ツールを実画面で確認。JWTのnbf・署名・期限検証は維持し、原因確認用の追加assertion診断を除去。初回の実配送・同一会話での予定設定と実行は残る。Codex収集予定はPAUSEDのまま。[実測と再開](verification/KNOWLEDGE_CHATGPT_DIRECT_20261107.md)。

2026-11-07 API直送をβへ反映：app `12c90a74`／build `PUEG4r4rcm6iz8en64hZV`。既存107検証を活用し、今回12境界・型検査込みbuild、035の別DB復元・旧行／checksum／再実行不変、3200／HTTPS βのmetadataと未認証401を確認。ChatGPT WebでもCIMD・scopeの自動検出を確認し、本人の許可・接続は完了。**ChatGPTの初回配送／同一会話での予定実行は未確認**。R3b是正は未完了、R4a完了・b以降を残す。[手順](runbooks/KNOWLEDGE_CHATGPT_SCHEDULE.md)／[実測](verification/KNOWLEDGE_CHATGPT_DIRECT_20261107.md)。

2026-11-07 API直送の是正：API直送は合意済みの既定。既存Googleログインを使う収集専用MCP・型付き配送・run束縛・再送回復を実装し、17境界テストと別DB復元でOAuth／移行を確認。β配置・本人の接続承認とChatGPTの初回実行を進める。Codex収集予定はPAUSEDのまま。R3b是正完了は未確認。[手順](runbooks/KNOWLEDGE_CHATGPT_SCHEDULE.md)／[実測](verification/KNOWLEDGE_CHATGPT_DIRECT_20261107.md)。

# Plunode 本運用への進行表

現在地は先頭とR6a／R6b行を優先する。U1〜U8行は旧区分の対応履歴であり、現行R1〜R6の未完了を示す一覧ではない。

**進捗報告：R6b完了｜R6はbまで・残作業なし｜全体はR1〜R6まで完了。** 現工程の完了状態・残り・全体の位置が短く伝わることを毎回優先し、現在地を先、予定終点（分母）を後ろに置く。記号や区切り数を固定する指定ではない。枝番追加・順序変更時も現在地と分母を更新し、「次」だけや細部だけで進捗を表さない。2026-11-06ユーザー補足。以下の説明や履歴を、この短い現在地の代わりにしない。

2026-11-07接続準備：ChatGPT Webログイン・GitHubインストール・スケジュール画面を確認。配送JSONの限定操作とrun束縛を実装し、clientと合わせ11件成功。**外側の配送経路とChatGPT予定は未接続**。API直送が既定であることを再確認済み。Issueの選択回答は待たない。Codex収集予定はPAUSEDを継続。[準備済み・本人操作の境界](runbooks/KNOWLEDGE_CHATGPT_SCHEDULE.md)。

2026-11-07訂正：資料収集は合意したChatGPT予定実行とは異なるCodex Sol highのcronへ接続されていた。対象予定をPAUSEDへ変更し設定で確認。API配送・自動公開の実証は保持するが、ChatGPT側の予定実行接続（R3b）は未完了として是正する。毎runの新規チャット生成とCodex利用への無断置換を標準にしない。[訂正・現状](design/KNOWLEDGE_MISSION_EXECUTION_CORRECTION_20261107.md)。

2026-11-07 R4a完了：新旧の通常検索・条件付きページング、同一対象の近傍／経路、対象→Themeの焦点と探索復帰、Record直リンクを接続。app `3d40f9ea`／build `SzWVz9U5EEJUwjunCF1OH` をmain／3200／HTTPS βへ反映。63件・型検査込みbuild・実GoogleのPC／390px確認成功、追加migrationなし。R4bの時間入力・多言語・Capsule、R5、R6は残る。[検証・制約・再開](verification/KNOWLEDGE_USAGE_R4A_20261107.md)。以下は各時点の履歴。

残りはR5の統合受入で概ね1〜2回、正式反映R6は別に1〜2回。推定であり、回数に合わせて対象を削らない。

2026-11-07 R3c完了：Chrome専用接続の実GoogleでWeb貼付→NASA原語訂正の自動公開、漫画の異種関係→自動公開・検索、重複再利用・未反映2項目の取消、年表Capsuleの固定版→比較→明示更新・保存・別タブ再訪をPC／390pxで確認。取消を反映済みとする誤表示と、項目の待機／公開反映中の表示を修正。app `adcc5ada`／build `WhSi2CEV7-AmSOpITEVrB`、main／3200／HTTPS βへ配置、追加migrationなし。38取込＋5 UI・lint・型検査込みbuild成功。[実操作・制約・次の入口](verification/KNOWLEDGE_MISSIONS_R3C_20261107.md)。R4の利用接続、R5のβ全体一巡、R6の正式公開は残る。以下は各時点の履歴。

残りの機能側はR4・R5。既存の工程表からの粗い推定は計2〜4回、正式反映R6は別に1〜2回。R3完了を全体完成とはせず、回数へ合わせて対象を削らない。以下の見積・未確認記述は各時点の履歴。

2026-11-07 R3c：資料本文の取得版・差分、固定版を指定する明示訂正、EntityなしTheme背景、任意の運営Web貼付をmain／3200／HTTPS βへ反映。app 8ebd580e／build T2REsZ0j7OT8ieC_nrXcn、追加034・別DB復元移行・旧行／checksum／再実行不変、61件＋取込37件と型検査込みbuildを確認。実APIはNASA本文取得・訂正受付まで。外部確認timeout／503、ブラウザURL安全判定による操作停止のため、実公開・異種テーマ・Capsuleまでの通し確認とPC／390pxを残す。R3完了・R4着手とはしない。[確認済みと再開](verification/KNOWLEDGE_MISSIONS_R3C_20261107.md)。

2026-11-07 R3b完了：アプリの予定実行から公開資料探索→範囲付きAPI配送→既存確認Workerの自動受理・公開を確認。NASA／ESAの2項目をTheme版4へ追加し、旧Theme版2の12件を保持。app `662cd121`／build `-a6v6--efFNwfdsRQGwbz`、main／3200／HTTPS βへ反映。上限待ちの次回時刻と、再開前の停止・期限照合も修正。追加migrationなし、55件と型検査込みbuild成功。 [検証・残件](verification/KNOWLEDGE_MISSIONS_R3B_20261107.md)。

2026-11-07 R3a完了：収集計画・範囲付き配送APIと運営画面をmain／3200／HTTPS βへ接続。app `a6b2e2ea`／build `zLg4ZAkesFvHBwwc8A6H_`、会員033追加、別DB復元・既存行／checksum・再実行不変を確認。52件＋既存取込37件を再利用し、実Googleで保存・編集・破棄・再訪・停止／再開、PC／390pxを確認。配送APIは資格なし401、専用資格では停止計画を取得しない。**予定実行の実接続はR3b、差分更新と実資料の通し確認はR3cで未完了**。[検証・残件・再開](verification/KNOWLEDGE_MISSIONS_R3A_20261107.md)。

2026-11-06 R2完了：Chrome専用の現在の接続を取得し、実Googleセッションで運営集計、通常Graphの元本文・意味分類・根拠をPC／390pxで確認。通常Workerの自動適用→公開→分類指定API検索と合わせてR2bを閉じた。全件のAI完了を待つ条件は追加せず、R3〜R5と正式公開R6は残る。app／buildは変更なし。[実操作・接続障害の分かった範囲](verification/KNOWLEDGE_ORGANIZATION_R2B_20261106.md#追補chrome接続の再取得と実画面確認を完了)。以下の未確認記述は初回配置時点の履歴。

2026-11-06 R2b：候補生成・二段階確認・意味対応／同一対象の自動適用をβへ配置。91件、別DB復元・知識009／会員032、実Gemini4例、型検査込みbuild成功。app `7dd6e0dc`／build `fbcBuqYLDLopQ63ecPKsr`。WindowsのブラウザURL安全判定により実画面確認が停止したため、画面とβ通常公開の最終確認を残す。[現在の到達点・再開](verification/KNOWLEDGE_ORGANIZATION_R2B_20261106.md)。R2の最終受入・全体完成とはしない。

更新：2026-11-06。**本運用初版は未完了です。U6だけでなく、U1〜U5で追加された機能同士の接続も残っています。** [文脈照合と再計画](design/PLUNODE_IMPLEMENTATION_REPLAN_20261105.md)を現在から先の実装順・完成判定の入口にします。過去の配置履歴や部分検証を、全体完成として扱いません。

2026-11-06追記：R2aを接続済み。[実測・再開・残件](verification/KNOWLEDGE_PATROL_R2A_20261106.md)。検証は[構造・処理の成立＋実データ走査＋代表例の実AI](design/KNOWLEDGE_ORGANIZATION_AUTOMATION.md#2026-11-06-合意成立を裏付ける検証で区切る)で区切る。全件を巡回する機能は維持し、全件AI完了・全結果の目視確認・理由のない再検証は完了条件にしない。R2aの周期巡回・差分追従と、R2bの候補確認・自動適用／公開を区別して報告する。

| 工程 | 現在地 | 利用できること／残っていること |
| --- | --- | --- |
| **R6a 正式監査・移行／資材準備** | **完了・Linux判定の見落としを補修済み** | 復元／再実行・資材／移行・backupと、TCP／Caddyの実機補修を確認。限定的な候補0件を全CVE修正と扱った判断は訂正記録を保持 |
| **R6b 切替・正式URLの受入** | **完了** | 正式Google／Theme／Capsule／同一URL共有・ChatGPT継続配送、TCP／Caddy補修と正式HTTPS／HTTP2・実API／3 Worker復帰を確認 |
| **R4a 通常検索・探索の利用接続** | **完了・β確認済み** | 新旧の全件条件検索・ページング、同一性の近傍／経路、対象→Theme焦点、探索復帰・直リンク再訪 |
| **R4b 時間入力・多言語・Capsule** | **完了・β確認済み** | 時刻・原表記・周期／定性・複数時期・特定時期への子軸、旧KG翻訳入口、Theme原文／訳文固定保存と明示比較。R5の全体一巡は残す |
| **R5 統合受入・移行準備** | **a・b完了・β確認済み** | 二実テーマ＋Themeなし・三入力経路・一般会員・異言語訂正・共有／旧保存・復元／publisherを確認。選択投稿も通常Workerの既存再利用まで成功 |
| U1–U2 共通原本・公開投影 | βで基本接続を確認 | 版・原本・公開世代は利用可。原語指定の訂正はR1aで修正。同一性→会員投稿の重複照合をR1bで接続。資料証明の共通台帳と新旧全件対象台帳はR1cで接続。取込APIはR1dで接続。収集照合の全面接続は残件 |
| U3 通常探索へのTheme統合 | R4aまでβ確認済み | 中央で年表／並列表示・探索復帰。R4aで旧KG／commonの全件条件検索・ページング、対象の焦点引継ぎを接続 |
| U4 Capsule接続 | βで代表経路を確認 | 年表断面の保存・Graph編集反映・共有。周期／定性等のフォームとTheme訳固定／比較はR4bで接続。共有等との統合受入はR5、直接作図は明示後続 |
| U5 利用者の登録・訂正 | βで基本接続を確認 | 対象必須・自動受理・状態・通知・帰属あり。Entity原文訂正・固定Record版読取をR1eで接続（正常例の実AI受理・自動公開をR1fで確認）。全入力から公開の一巡と一般提供はR1/R3/R5へ |
| U6a–b 資料の取得・読取り | βで確認済み | 指定資料をPC Workerが取得し、根拠確認を経て共通原本へ登録。予算・停止・再送を管理 |
| U6c 後追いの意味整理 | βで確認済み | 具体的な関係語を残し、定義を確認して検索上の意味を付ける／解除する |
| 多言語・投稿重複の基礎 | βで代表経路を確認 | 訳文版・生成・訂正・一部Capsule固定・関連付け済み別IDも使った会員投稿の再利用。訳名検索／Graph／Theme、外部取込の照合はR1dで接続。収集への全面接続は未完了 |
| **U6d 同じ対象の整理** | **今回βへ反映・実操作確認済み** | 重複候補を比較し、根拠と対象の内容版を固定して関連付け／解除。検索と別登録への導線へ反映 |
| **U6 全データ巡回・整理の自動化** | **R2a・b完了、β通常公開と実画面を確認済み** | 新旧全件の周期巡回・差分追従・整理入力から候補生成・根拠確認・自動適用／公開へ接続。巡回済みを整理済みとせず、保留・枠待ちを区別する。全件AI完了は開発完了条件にしない |
| **設定後の資料探し・定期収集** | **R3b是正完了・ChatGPT同一会話／API直送を確認** | 設定した問いから予定実行が資料探し→API配送→自動公開。本文差分・明示訂正・Web貼付と実テーマの通し確認済み。IssueはAPI不成立時の代替。URL探索APIは前提にしない |
| リンク・取得先・AI入力の安全性 | R1hで資料リンク共通化、AI境界照合は継続 | 外部遷移先の表示、危険なURL、取得先／転送先の制限、AIインジェクションの権限境界と攻撃例検証をR1〜R5へ。完全な独自防御基盤は作らない |
| U6e 外部パッケージの取込 | R1d・R3でAPI／予定配送／Web貼付を接続・確認 | 予定配送はR3b、Web貼付と実テーマの明示訂正・取消はR3cで確認済み。IssueはAPI不成立時の代替候補。厳密な参照・重複防止・部分不正・再送・訂正を含めて取り込む |
| U6f 収集の通し確認 | 未完了 | 異なる二つの実テーマとテーマ無しの登録を一巡。停止・再開・上限・後追い整理まで確認 |
| U7 統合受入・移行確認 | 未完了 | 既存KG・会員・通常探索との総合確認、残差分・移行・運用引継ぎを閉じる |
| U8 正式公開 | 未実施 | 公開前のVPS Linux脆弱性対応（未調査の備忘）を含め、確認済み資材を公開し正式URLで確認。現作業の公開指示には含めない |

2026-11-07 PC再起動から復帰。Webと5 Worker、3200／HTTPS βのTOP・通常Graphを確認。R3aは作業branch `a5ae031f` で実装・52件・既存取込37件・型検査／lint・033の別DB復元確認まで済み、C空き0／WSL readonlyでbuildが中断したため、main統合・稼働DBの033・β配置は未実施。既存app `7dd6e0dc`／build `fbcBuqYLDLopQ63ecPKsr`を再開した。[復帰・保全・次の作業](verification/REBOOT_RECOVERY_20261107.md)。R3aの配置、bの予定実行接続、cの差分更新・通し確認が残り、初版完成とはしない。

## R1jの今回到達点

2026-11-06 R1j：配置profileと用途別capability、送信・公開・再開時の認可を共通化。βの許可会員・既存資格は維持。外部翻訳取込も公開文脈／wire／attemptの照合へ接続した。208件・型検査込みbuildと実Googleの草稿作成・保存・再訪、PC／390pxを確認。app `db9303fe`／build `2QST9Iieq0L0g-6y3nJDa`、追加migrationなし。**R1の共通契約は完了、次はR2の全データ巡回・自動整理。本運用初版全体は未完了。** [実操作・保全・次の入口](verification/KNOWLEDGE_DEPLOYMENT_R1J_20261106.md)。

## R1iの今回到達点

2026-11-06 R1i：訳文の意味一致確認に固定した公開文脈・hash・依存版を接続し、送信前／受理／再開時に再検査。152テスト、実AIの補修後最終3例と実Googleの確認1回→自動公開を確認。原文2版・Record28版を保持。app 949dcf1b／build igP4lAgYwqySRsHBZpIUB、追加migrationなし。R1全体は未完了で、次は配置別認可と境界照合。[実操作・配置・引継ぎ](verification/KNOWLEDGE_TRANSLATION_REVIEW_R1I_20261106.md)。

## R1hの今回到達点

2026-11-06 R1h：同名候補に分類・説明・関係端点と任意の関連知識を表示し、8画面の資料リンクに実host表示と危険URLの抑止を共通化。187テスト、実Googleの対象変更・草稿保存／再訪と390px幅を確認。app c70aa3c0／build CCFcwQNpAsu6DO5SpjnZU。追加migrationなし。R1全体は未完了で、配置別認可と訳文の意味一致確認に公開文脈を固定する処理が残る。[実操作・配置・引継ぎ](verification/KNOWLEDGE_SELECTION_LINKS_R1H_20261106.md)。R2の全件自動巡回、R3の設定後の資料探し・定期配送、R4の新旧探索／入力／多言語、R5のβ全体一巡は初版の必須範囲のまま。

## R1gの今回到達点

翻訳の公開文脈・文脈hashでの再利用・公開停止時のcache読取停止を接続した。66テスト、実AI修正後3例、実Googleで生成→編集草稿・再訪を確認。送信1回のまま再利用した。会員031追加、app83dd4081／build dgujqpNWl8Q-yJiuYC9sd。R1全体は未完了で、次は同名候補・新旧対象と配置別認可・外部遷移／未信頼入力の不足。R2〜R5の範囲は維持。[実操作・配置・引継ぎ](verification/KNOWLEDGE_TRANSLATION_CONTEXT_R1G_20261106.md)。

## R1fの今回到達点

サービス側上限400回／日、評価内数100回へ見直した。AI StudioでGoogle側500回／日を再確認し、両者を混同する文言を修正。台帳を保って待機したR1eの訂正を再開し、実Gemini 3.1の1回で原資料照合・Entity原文訂正・自動公開・投稿者表示まで確認した。元ID・旧固定版は保持。R1の実AI正常例の未確認を閉じ、翻訳文脈／cache・対象識別・新旧接続／認可・安全境界の残件へ進む。103テストとbuild、3200／HTTPS β反映を確認。[検証](verification/KNOWLEDGE_AI_BUDGET_R1F_20261106.md)。

## R1eの今回到達点

共通Entityの名前・別名・説明・原語を、理由と根拠付きで訂正する入力と共通受理へ接続。投稿結果／公開活動から当時の内容版を読み、現在版へ別に進める。app 15127903／build EzloeT0Q_uvvVuE-f0Zyx、main／3200／HTTPS βへ反映。141件成功、実Googleの保存・再訪・受付と内容版1/2の読取、390px幅を確認。新規訂正は無料枠のため自動再開待ち（11月6日17時JST以降）で、実AIによる専用方針の最終受理は未確認。追加migrationなし。[検証](verification/KNOWLEDGE_R1E_ENTITY_HISTORY_20261106.md)。

## R1dの今回到達点

2026-11-05、専用資格・永続受付・項目別結果・共通受理をmain／3200／HTTPS βへ配置。NASAの実資料→Gemini3.1→既存知識再利用、同じ再送、409、部分不備、取消を確認。app6eb03db5／build mo4S9Ce_4UXLiGNfVWlZf。130テスト成功、会員030追加と別DB復元・保全確認。共通無料枠は80/80回で、以降は次の利用日を待つ。**R1全体は未完了**。 [検証・確認先・残件](verification/KNOWLEDGE_IMPORT_R1D_20261105.md)。

## 残りの見込み

**R1〜R6で合意した機能構築・β統合・正式アプリ受入・Linux補修を確認済み**。実物backup復元／migration・正式公開・ChatGPTからの実登録と同じ予定による継続配送・通常公開・正式利用の確認結果は保持する。固定kernel更新・再起動とCaddy公式安定版への補修、正式サービス復帰、標準／ESM更新0件とbackup復号を確認し、R6の残りを閉じた。別プロジェクトの監視unit失敗は記録して保持し、VPS全サービスの無障害保証とはしない。年表同士の比較／マージ、年表の直接作図、全件の訳文を先に生成し切る運用は従来どおり後続構想であり、今回新たに削った範囲ではない。全件巡回・自動整理は初版に含み、公開後も通常処理を継続する。全データが既に一度AI確認・整理を終えたとする報告ではない。

「初版の機能実装完了＋β統合検証」は、合意した機能全体を構築してβで一連の利用を確認する到達点。VPS切替・本番向け移行・Linux脆弱性対応・正式URL確認はR6の公開工程で、未実装機能の残り箱にしない。

## 最新の追補：3.1採用と待機投稿の完了

2026-11-05 Gemini 3.1 Flash-Liteを比較評価しβ標準へ採用。既存60件は58有効回答、正常20/20が受理候補、非受理想定の誤受理候補0（2件未判定）。重複・翻訳・収集と同じ実wireの7例も成功。待機中の同じ投稿は8回目の3.1で原資料照合まで完了し、既存知識を再利用・Record／活動／Capsule不変を確認。app 298cebc7 / build GJ83iMCf0BBwsL-IlJzkJ、main／3200／HTTPS βへ反映。追加migration・課金・VPS変更なし。 [実測・制約](verification/GEMINI31_REVIEW_BETA_20261105.md)。確認時の当日共通予算は79/80回で、評価分も計上済み。上限後は翌利用日まで自動待機する。R1c以降の残り工程と回数見込みは前掲のまま、次は取込API受付・配送へ戻る。

## 最新の区切り：R1c部分完了

取得証明を会員受理・収集登録と同じtransactionで共通保存し、会員側の資料比較を共通台帳へ接続。旧公開receipt8件から証明を再構成した。common71／旧KG5,711を全件列挙し、未完了世代を確定一覧と混同しない台帳を実装。216件と別DB復元／再実行、元データ保全、実Googleの投稿・テーマ・既存探索を確認。app 94bcf7dc / build VgN_c2H7-gtkdB7qFcShz、追加知識007、main／3200／HTTPS βへ反映。3276／正式VPSは未更新。[実測・再開・制約](verification/KNOWLEDGE_R1C_ACQUISITION_INVENTORY_20261105.md)。

**R1全体は未完了**。専用資格と永続package／項目receiptを持つ取込API・実配送、Entity原文訂正・固定版reader・翻訳文脈／cache等が残る。R2の周期巡回・候補生成・確認・自動整理は、全件列挙ができたこととは別に実装する。通常分の管理者必須操作を増やす方針ではない。残り回数は前掲の幅を維持し、次回はAPI受付の実接続を主対象とする。

同じ受付版2の5回目（20:19）・6回目（20:53）はHTTP503。次回21:50ごろに自動再試行。その後、ユーザー指示で変更後の同じwireを評価として1回だけ確認し、Googleから需要集中を明記した503を受信。成功未確認のまま一時不調として調査を区切り、通常job・自動待機は維持。最終「登録済み」は未確認で、原Recordの版・全原本の版hash・投稿者活動・Capsuleは待機前と一致。すべての過去失敗が503だったとは断定しない。

## 一時障害の追補

投稿確認の3回停止を、無料予算と1項目1日8送信上限を守る自動待機・再開へ変更。HTTP statusと安全な通信診断を保存します。同じ受付版2が4回目へ自動再開し、DNS EAI_AGAINを確認しました。現在は再試行待ちで、実AIの最終「登録済み」到達は引き続き未確認です。app a9682921／build xJavi_2YvZdx26ouGAToE、main／3200／HTTPS βへ反映。[実測・84テスト・保全・再開](verification/KNOWLEDGE_AI_RETRY_20261105.md)。R1全体と初版全体の残件・見込みは維持します。

## 今回の区切り

**R1bを部分完了しました。** 同一性を検索と会員投稿の重複照合で共用し、別IDからの同じ事実を既存Recordへ再利用します。資料のURL・書誌・取得本文の比較関数を揃え、外部packageの認証・再送・項目別結果・API契約を具体化しました。143件と会員投稿／相談63件、build・型検査を確認。実Googleの受付・別ID候補生成は確認しましたが、外部AI接続が3回失敗し、βの最終「登録済み」到達は未確認です。**R1全体は未完了**です。

app source `616f1840` / build `AQsmThdwxZZSYkAt7EMg0`をmain／3200／HTTPS βへ反映。追加migrationなし、3276／正式VPSは未更新。[実操作・保全・再開・残件](verification/KNOWLEDGE_R1B_IDENTITY_DUPLICATES_20261105.md)／[外部取込契約](design/KNOWLEDGE_IMPORT_CONTRACT.md)。

共通取得証明・新旧対象台帳はR1cで実装済み。次は永続packageと認証付きAPI、送信元の小さい実接続を進めます。Entity原文訂正・固定版reader・翻訳文脈／cache・同名候補の識別・安全境界の残件も維持します。全データ巡回、自動資料探し・定期収集は初版の必須残件です。

直前のR1aでは原語だけの訂正、運営の旧言語継承、Theme文脈の訂正を修正し、103件と実Google・Geminiで確認しました。[R1a記録](verification/KNOWLEDGE_R1A_LANGUAGES_20261105.md)。

以下は直前のU6d配置記録です。

同名を自動的に同一とせず、運営が比較できる管理画面と、根拠・内容版・判断履歴を残す関連付けを実装しました。既存の関係の両端やIDを破壊的にまとめず、現在の検索と別登録への移動に使います。Graphの複数ノードを一つに畳む表示、収集・外部取込での候補選択への全面接続は、この段階の完了と混同しません。

確認先：[βの対象整理](https://graph-beta.isinxnisi.com/operations#identity)（運営ログイン）、[関連付け済みWebbの探索](https://graph-beta.isinxnisi.com/?kentity=submission%3A47181407aa48fae85513c57ff2d92fa1%3Aentity%3A3b8d31737c458f1c)。app source 1533a9fd / build QoUVviDCX8He2jvYcdER7。main・localhost:3200・HTTPS βへ反映。正式VPSは未更新。[検証・再開・制約](verification/KNOWLEDGE_ENTITY_IDENTITIES_20261105.md)。

現行の全体契約は[本運用統合計画](design/PLUNODE_PRODUCTION_INTEGRATION.md)、工程別の引継ぎは[ハンドオフ](design/PLUNODE_PRODUCTION_HANDOFF.md)、今回の詳細は[同じ対象の整理](design/KNOWLEDGE_ENTITY_IDENTITIES.md)を参照してください。
