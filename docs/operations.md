# 管理・テスト・復旧

## 管理者の操作

1. [設定](http://localhost:3000/settings) で組織コードを確認し、必要に応じて組織名を変更する。コードとタイムゾーンは固定。
2. 「ユーザーを追加」で表示名、未登録のメール、16文字以上の初期パスワード、権限を設定する。新規アカウントのみ作成可能。既存メールのアカウントを他組織に自動で紐付けない。招待メール・再発行機能はないためローカルデモ専用とする。
3. 「編集」から権限変更、停止、再開を行う。変更対象の既存セッションは失効する。自分の権限を変更した場合は再ログインが必要。最後の有効な Admin は降格・停止できない。
4. 停止を拒否された場合は、担当顧客と未完了の導入工程を引き継ぐ。担当を変更するとその企業の未完了タスクと未完了工程が再割り当てされる。活動履歴は記録者を保持する。

|操作|Admin|Manager|Member|
|---|---|---|---|
|組織設定・ユーザー管理|可|不可|不可|
|顧客の削除・主担当の変更|可|可|不可|
|顧客編集・導入・活動・タスク・分析・CSV|組織全体|組織全体|主担当のみ|
|表示テーマ|端末ごと|端末ごと|端末ごと|

## 再現テスト

Docker Desktop と openssl を利用する。README に沿って .env を用意し、ルートから実行する。

```sh
docker compose up -d web
docker compose logs --tail 15 web
sh scripts/qa.sh
```

web の起動完了後に実行し、同時に複数起動しない。ポート 3100 は web コンテナ内でのみ使用する。テスト専用の DB・API を一時起動し、ランダムな認証情報と新しい架空データを使う。テストは DB 初期化、Go のテストと vet、Vitest、Next.js 本番ビルド、TypeScript、Chromium の順。必要に応じて web コンテナに Chromium を追加する。通常終了時は一時コンテナを停止する。テスト時のビルド出力は web コンテナの /tmp に置く。

個別の依存検査は `docker compose exec web npm audit` と `docker compose exec api go mod verify` を実行する。Go の後者はダウンロード済みモジュールの整合性確認。Go の既知の脆弱性検査は `docker compose exec -T api go run golang.org/x/vuln/cmd/govulncheck@v1.11.0 ./...` で実行する。

## 障害時の切り分け

- 接続できないときは `docker compose ps -a`、`docker compose logs --tail 50 migrate api web`、`curl -i http://localhost:3000/api/v1/health` の順に確認する。ログを共有する場合は事前に個人情報と秘密値を除く。
- 401 は再ログイン、403 は権限、アクセス元と CSRF、409 は競合や担当引継ぎ、422 は CSV の行番号、429 は試行制限を確認する。
- 既存 DB の初期パスワードは .env の変更だけでは更新されない。データ保持のためボリュームを削除しない。マイグレーションの down は検証専用。
- バックアップは iCloud 同期外のアクセス制限されたディレクトリに保管する。DB のダンプにはハッシュ・セッション・顧客情報が含まれる。以下は新規ファイルへの退避例。BACKUP_DIR は事前に指定する。

```sh
set -eu
umask 077
file=$(mktemp "${BACKUP_DIR:?set BACKUP_DIR}/successhub.XXXXXX")
docker compose exec -T db pg_dump -Fc -U successhub successhub > "$file"
docker compose exec -T db pg_restore -l < "$file" >/dev/null
```

復元試験はアクセス制御された空の検証用 PostgreSQL に限定する。検証先で `createdb` により専用 DB を作り、`pg_restore --exit-on-error --single-transaction --no-owner` に復元先を明示する。件数とスキーマ版を照合し、セッションを再利用しない。開発 DB の置換は別途承認が必要。

## 公開前の課題

Compose はローカル向け。外部公開前に DB の実行ロールとマイグレーション権限の分離、HTTPS 終端、秘密値管理、パスワード変更・招待、ログ管理、バックアップ運用を整備する。APP_ORIGIN に HTTPS のオリジンを末尾スラッシュなしで指定すると、Origin をその値に限定して Secure Cookie を発行する。反映には API コンテナの再作成が必要。試行制限は単一プロセス内で、接続元の枠はプロキシを通る利用者で共有される。複数台運用前に信頼するプロキシ範囲と共有ストアを決める。
