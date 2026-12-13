# 収集Workerの処理結果

issue-64-dot-oda-onepiece-20261029：**retry-wait**

公開apply・restore・本番配置は行わない。承認者名は本人認証の証明ではない。

Command '['git', '-c', 'http.version=HTTP/2', '-c', 'http.lowSpeedLimit=1', '-c', 'http.lowSpeedTime=20', '-c', 'credential.helper=!"/mnt/c/Program Files/Git/mingw64/libexec/git-core/git-credential-manager.exe"', '-c', 'credential.interactive=never', '--git-dir=/home/isinxnisi/.local/share/plunode-collection-worker-phase-b-20261020/control.git', 'push', 'origin', 'b7b97cbcb319a523943a71f3b1cb4bd799c73ac7:refs/heads/codex/collection-control']' timed out after 90 seconds

```json
{
  "counts": {
    "approvedWorks": 1,
    "preparedWorks": 0,
    "preparedPeople": 0,
    "batches": 0,
    "holds": 1,
    "networkAttempts": 4,
    "reusedWorks": 0,
    "reusedPublishedClaims": 0,
    "reusedHeldWorks": 0
  },
  "status": "prepared-candidates-not-accepted"
}
```

収集候補／正式受入済み未適用／公開snapshot収録は下記資料の接続ごとの状態を参照。公開画面の実探索確認ではない。

