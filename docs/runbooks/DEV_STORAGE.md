# 開発PCのWSLとDockerの容量管理

制作室のWindows自動起動と保存先は[制作室の手順](../../prototypes/theme-video/studio/README.md)にある。

## 容量レポートを開く

Windowsのスタートメニューで **Plunode Storage Monitor** を開く。このPCの操作画面 `http://127.0.0.1:8786/` に、Cドライブの現在の空きと100 GB（100,000,000,000 bytes）までの不足を表示する。下のUbuntuの内訳は領域全体を大きい順に並べ、各項目から上位の子ディレクトリを展開できる。Cドライブの空きと2本のVHDXは、11月10日の圧縮直後の実測と比較できる。[圧縮直後の実測](../verification/DEV_STORAGE_COMPACTION_20261110.md#手動圧縮後の復帰完了2014-jst確認)

| 操作 | 実行内容 |
| --- | --- |
| 重複した配備用tarを確認 | `.local` の既存配送用tarを読み取り、同じ内容の復旧資材を保持している候補と、Ubuntu内で整理できる割当容量を表示する。表示を確認して削除ボタンを押すと、共通ロック内で再照合して配送用tarだけを整理する。 |
| 今すぐキャッシュを整理 | Windowsの既定領域にあるnpm・pipのキャッシュと、既存スクリプトが識別したUbuntuのNext.jsキャッシュを整理する。Cの処理前後の実測とUbuntu内の回収量を別に表示する。 |
| AIに整理を依頼 | 保存済みの最新計測と現在のCの空きを渡し、Codexが入力なしで読み取り調査を始める。対象・容量の目安・根拠・次の操作を画面に表示する。保存済みの計測がなければ先に計測する。 |
| 再計測 | 日次タスクと同じ計測を実行し、最新値と内訳を更新する。 |
| Windows のストレージ設定 | Windows側から直接減らせる一時ファイルなどを確認する画面を開く。 |

機械整理でCドライブに直ちに戻る分は、Windowsで実際に片づいたキャッシュの量に依存する。大きく回収する場合は、AIの調査結果をもとにWSL・Docker内を整理し、停止時間を確保して圧縮前後を測る。操作画面は同じPCのループバックで起動し、操作がない状態が30分続くと終了する。再開はスタートメニューから行う。日次計測は別タスクで動く。[npmのキャッシュ](https://docs.npmjs.com/cli/v10/commands/npm-cache/) ／ [pipのキャッシュ](https://pip.pypa.io/en/stable/cli/pip_cache/)

配送用tarは内容を読み取るため照合に数分かかることがある。対象は3日以上変更されていない64 MiB以上のPlunode配送用tar。封印、全格納ファイルのバイト列とモード、使用中のパスを確認する。表示後に候補や保持先が変わった場合は再照合する。配送用tarを整理した容量はUbuntu内の使用量で、Windows側の回収は必要に応じて圧縮前後を計測する。

`Plunode-DevStorageReport` がWindowsのログオン中に毎日12:45に計測する。空き30 GiB未満で「注意」、15 GiB未満で「要確認」。日次の比較元は前日以前の直近記録で、日別JSONを最大30日分保存する。出力先は `%LOCALAPPDATA%\Plunode\dev-storage\monitor\latest.html`。Windows内でブラウザが直接開く。WSL停止中はCドライブなどWindows側を計測し、Ubuntuの内訳は稼働中に取得する。

Ubuntu内の内訳はルートと同じファイルシステム上の割当済みブロックを、WSLのシステムコマンド `du` で一度だけ集計する。マウントされた別のドライブを除外し、親子の容量を重ねず、表示下限未満のファイルも合計に含める。`df` 相当の使用量と集計値の差を表示する。Dockerの内訳はDocker Desktopの集計から取得する。イメージの専有容量は共有レイヤーを除き、同じイメージIDの複数タグを数えない。[Dockerの集計項目](https://docs.docker.com/reference/cli/docker/system/df/)

リポジトリを開いたWindowsのPowerShellでインストール・手動再計測ができる。手動再計測後はブラウザを再読み込みする。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-storage-report-task.ps1 -Mode Install
Start-ScheduledTask -TaskName Plunode-DevStorageReport
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-storage-report-task.ps1 -Mode Status
```

「AIに整理を依頼」はWSLのCodex CLIでGPT-6.2 Sol／高を使う。直前と保存期間内で最も古い計測から増えた領域、圧縮直後からのVHDXの差、現在の内訳、前回の全体調査を渡す。同じパスの比較値がない場合は現在の容量を調べる。

100 GBまでに必要な空きを基準に、容量が増えた原因と、現在の使用量が大きい領域を調べる。要約ではCドライブに直接戻る分、Ubuntu・Docker内で解放できる分、圧縮後に確認する分を示す。候補に載らなかった箇所も「主要箇所の調査結果と保留理由」に残し、次回は前回の判定と保留の解消条件を使って、増えた箇所や大きな未確認箇所を先に調べる。

候補は1件でも複数でも選べる。選択が空なら案全体を確認する。「条件を反映して再調査」では追加条件と制作室の除外も指定できる。対象を絞った再調査の後も、次回に渡す全体調査を保持する。

「ターミナルで照合して整理」はGPT-6.2 Sol／高とフルアクセスで起動する。Codexが通常の候補の使用状況と復元条件を先に読み取りで照合する。何を片づけて何が残るかが示されたら、「整理お願いします」で整理可能分をまとめて承認できる。一部だけ選ぶこともできる。削除・移動はその承認後に行う。動画制作データ、Dockerの現行版・直前の復帰版、稼働中・停止中のコンテナが参照するデータを保護する。「読み取りで相談」は読み取り専用の権限で開く。

制作室の `cases` は案件の原稿・素材・動画・音声・編集データ・再生成キャッシュを含む。採用の有無、制作中、過去版にかかわらず制作データは保護する。容量モニターで区別して数えるキャッシュは、Remotion webpackとパスから確認できる `.pack`。計測値は回収確定量とはせず、使用中かの確認を要する。制作室だけを選ぶと読み取り専用で開く。制作室とほかの候補をまとめて確認するには「読み取りで相談」を使う。[制作室の保管と容量](../design/THEME_VIDEO_STORAGE.md)

## 増加を見る

WindowsのCドライブの空き、Ubuntuの仮想ディスクとDocker Desktopのデータ用仮想ディスクのファイルサイズ、Ubuntu内の使用量を別々に記録する。WSLで表示される空きには、Windows側から追加で割り当てられることを前提とした容量が含まれる。[MicrosoftのWSLディスクの説明](https://learn.microsoft.com/en-us/windows/wsl/disk-space)

```powershell
Get-Volume -DriveLetter C
wsl -d Ubuntu -- df -h /
docker --context desktop-linux system df
```

リポジトリ内の `backups/`、`.local/` と、`/tmp` に残るビルドを集計する。Dockerのimage・build cache・volumeは別項目で、imageの表示サイズには共通レイヤーが含まれる。

## 生成物の保管と整理

### 手動照合の保持基準

正式・βそれぞれの現行版と直前の復帰可能な1世代を、配備台帳・切替記録で特定する。Webだけを切り替えた場合も、現行と復帰時に必要なWorker・構成を確認する。稼働中の作業、検証中・未受入の候補、コンテナが参照するイメージは保持する。停止中のコンテナとそのデータも保護する。

| 対象 | 整理できる条件 |
| --- | --- |
| Windows TempのWSL swap | Windows側のファイルハンドルとWSLの使用先を確認し、対象パスへの参照がないと判定できる。稼働中に判定できない場合は、別途合意した停止枠で確認する。更新日時は使用状況を調べる手掛かりにする。 |
| クラッシュダンプ | 関連する障害調査が終了したか、必要な診断資料を別に保持したことを確認する。未着手なら採取後7日を目安に要否を判定する。 |
| Dockerイメージ | 後続版の採用または候補の退役を確認し、封印済み資材とタグ・イメージID・レイヤーを照合する。稼働中・停止中を含めコンテナ参照が0件のローカル単独タグを対象にする。 |
| BuildKitキャッシュ | Plunodeの再生成可能な工程を特定し、最終利用から72時間以上、回収可能、未共有を確認する。子レコードがある場合は末端まで追い、すべて同じ条件を満たすグループだけを具体的なIDで扱う。 |
| 旧作業ディレクトリ | 作業と稼働時の参照を確認する。依存パッケージなどの生成物は再生成元を確認して整理する。固有の結果やログが混ざる場合は対象を分ける。 |
| 配備用tarと復元アーカイブ | 保持世代ごとに検証済みの復元セットを確保し、内容を照合できた中間tarや配送コピーは使用終了後に整理する。標準より古い世代を保持する場合は復旧・監査・障害調査などの用途と解除条件を記録する。退役済みの復元セットを整理する判断は、参照と固有資料の確認を含め個別に行う。 |

原本、必要な唯一の復元コピー、DBダンプ、固有の証跡はそれぞれの保持方針に従う。動画制作室の動画・音声・素材・編集プロジェクト・台帳は、制作段階や採用状況を問わず保護する。

容量上位のworktreeは、まず `git worktree list --porcelain` で登録先とHEADを特定する。変更・未受入コミット・実行中プロセス・コンテナのマウントを確認し、`du` で配下の `.local`、依存パッケージ、ビルドとソースの使用量を調べる。2026年12月3日の実測では、上位3件の計18.79 GBのうち約17.42 GBが `.local` の配備・検証作業物だった。worktree単位の整理に先立ち、そこで発見した配備資材を通常の復元・重複照合にかける。`~/.local/state` では `plunode-releases`、`plunode-previews`、`plunode-theme-automation` を用途別の入口にし、稼働先と復帰先を特定してから過去の展開物を調べる。

読み取り照合では、対象のパス・タグ・ID、件数、容量、使用状況、復元先または再生成方法を示し、Git worktreeが候補に含まれるかを明記する。保留には不足している証拠と確認する時点を添える。容量はWindowsの直接回収、Ubuntu・Docker内の再利用、VHDX圧縮後の物理回収を分けて報告する。承認後は共通ロック内で対象と保護条件を再照合し、一致した対象だけを整理する。

### 既存の整理ツール

- 隔離ビルドは終了時に一時ディレクトリを片付ける。引き継ぐ実行では、固定SHA、結果とログ、必要な比較資料を残す。稼働中のビルド、直前の復帰版、未受入の候補は、その操作が終わるまで保持する。
- 配備時は封印したステージを保管する。イメージの梱包と照合は一時領域で完了させ、確認後に復元用アーカイブを確定する。配送用のtarは通常フローの終了時に片づける。DBダンプ・復旧手順・固有の証跡は、それぞれの保持方針に従う。
- Windowsのタスク `Plunode-DevBuildCache` は日曜13:15（PCのローカル時刻）に実行する。Plunodeのビルドと識別できる退避先に限り、3日以上使っていないwebpack・Turbopackのキャッシュを点検する。共通ロックが使用中の場合は30分間隔で最大4回再試行する。結果は `%LOCALAPPDATA%\Plunode\dev-storage\last-run.log`、次回予定はタスクスケジューラで確認できる。インストールはリポジトリから次を実行する。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-build-cache-task.ps1 -Mode Install
```

手動ではUbuntuのリポジトリで次のコマンドを使う。引数なしのキャッシュ・旧展開物の確認は読み取りのみ。

```bash
python3 scripts/dev_build_cache.py
python3 scripts/compact_release_layouts.py
# 手動holdを取得後、再確認してから適用
python3 scripts/dev_build_cache.py --apply --token "$token"
python3 scripts/compact_release_layouts.py --apply --token "$token"
```

Dockerの旧版は、運用者が正式採用済みの後続版と退役したステージを特定する。現行・直前の復帰用・検証中の候補は保持する。封印済みステージで復元できる、コンテナが参照しないローカルの単独タグを整理する場合は、対象を一件ずつ指定する。

```bash
python3 scripts/dev_release_image_cache.py "$retired_stage"
python3 scripts/dev_release_image_cache.py "$retired_stage" --apply --token "$token"
```

復旧には保存した `images.tar.gz` を使用し、既存の公開手順で再照合する。保守対象は開発PCの `desktop-linux`。Dockerは稼働中・停止中の共用サービスを含むため、対象のコンテナとvolumeを維持する。コンパイラ用のビルド時マウントはDockerのbuild cacheとして管理される。[Dockerのbuild cache管理](https://docs.docker.com/build/cache/garbage-collection/)

## Windowsで物理容量が必要なとき

Ubuntu内で整理したブロックは次のビルドに再利用できる。WindowsのCドライブに容量を戻すには、まずCの空きとVHDXの実サイズを再測定する。このPCで実績のあるオフライン圧縮は、稼働サービスとコンテナを控え、WSLを使うCodexを終了し、独立したWindows管理者端末で停止・圧縮・復帰を行う。制作中・他案件の稼働中は別途停止時間を確保する。[前回の圧縮と復帰記録](../verification/DEV_STORAGE_COMPACTION_20261110.md#手動圧縮後の復帰完了2014-jst確認)

オフライン圧縮の予定が日次計測・週次整理と重なる場合は、開始前に `Plunode-DevStorageReport` と `Plunode-DevBuildCache` の稼働状態を確認する。保守のために一時停止したタスクは復帰後に戻す。

## 2026-11-26の実測

11月10日の圧縮直後と比較すると、UbuntuのVHDXは91.41→162.58 GiB、Docker Desktopは70.78→101.62 GiB。Ubuntuのプロジェクト内では `backups/` が39.91 GiB、`.local/` が21.99 GiB、これとは別に `/tmp` が35.56 GiBで、Plunodeに関連する名前のディレクトリは少なくとも26.3 GiBあった。前回増えていた収集Workerの一時Git packは今回0。制作室のWindows側データは約0.31 GiB。

| 項目 | 実施結果 |
| --- | --- |
| Ubuntuのキャッシュと旧展開物 | コンパイラキャッシュ32か所・15,596,367,872 bytes、封印済みアーカイブと一致した5ディレクトリ・4,425,662,464 bytes。合計18.65 GiB。Ubuntuの使用量は157.46→138.81 GiB |
| Docker Desktop | 退役した10回の配備に由来する12個のタグを復元用アーカイブ・ローカルの実イメージと照合。image件数420→408、表示サイズ58.26→56.08 GB。Plunodeのコンパイル工程、最終利用72時間以上、共有なしのBuildKit記録も個別に指定し、4件で合計約2.45 GBの整理を報告。両数値にはレイヤー共有と再分類がある |
| 保全・疎通 | 24コンテナのID・イメージ参照・状態と68 volume名が前後一致。ローカル3200・HTTPS β・正式のdatasetが200。制作室は既存の保存先のままログオンタスクから200 |
| Windowsの空き | 約11 GiB。オンラインtrim後も両VHDXの長さは同じ。F:はNTFSが要修復（Spot Fix Needed）のため、唯一の復旧用コピーの移動先には使用していない |

## 2026-12-03の再調査

- Ubuntuの使用量165.5 GiBのうち約135 GiBは、`/tmp` 31.9、Plunodeの `backups/` 28.6、ユーザーの `~/.local` 28.0、Plunodeの `.local/` 25.8、`~/1.projects/.worktrees` 20.6 GiB。ファイル集計とファイルシステム使用量は0.1 GiB未満の差で一致した。
- 11月10日の圧縮ではUbuntu・DockerのVHDXが計99.4 GiB縮小。その時点から2本のVHDXは約122 GiB増え、Windowsの空きは107.7→13.3 GiB。11月26日にUbuntu内で整理した18.65 GiBはファイルシステム内で再利用できる領域となり、その回のCドライブの物理回収には至らなかった。
- DockerのImagesは61.44 GB。`plunode-knowledge-ops` と `graph-knowledge-ops` の47イメージはコンテナ参照が0件で、専有分は計約20.1 GiB。退役・復元確認が必要な単位として記録した。Local Volumesは33.5 GB、Build Cacheは約12.2 GB。
- 11月29日のNext.jsキャッシュ週次整理は共通ロックでスキップ。週次タスクの対象は認識できるコンパイラキャッシュで、隔離ビルド・配送用tar・旧配備・worktreeはそれぞれの運用で終了時や退役時に扱う。
