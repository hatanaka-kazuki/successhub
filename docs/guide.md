# 操作ガイドと個別テスト

[起動手順](../README.md#ローカルで試す)に従って起動し、以下のコマンドはリポジトリのルートで実行する。

## 構成

Node 24 / Next.js 16 / React 19 / TypeScript / Tailwind CSS 4。ブラウザからの API は Next.js が内部の Go 1.26 / chi に転送する。PostgreSQL 17 はホストに公開しない。ローカル開発限定で DB 初期管理ロールを共用している。本番前に権限分離が必要。依存は package-lock.json と go.sum で管理する。

DB 起動後、database/up.sql がトランザクションと排他ロックで未適用の SQL を実行する。追加時は番号付き up/down と適用判定を追加する。down はテーブルを削除するため検証用 DB に限定する。

シードは任意。JST の実行日または初回の SEED_DATE（YYYY-MM-DD）を基準に連番と剰余で再現可能な架空データを作る。組織 demo があればスキップする。日次利用は直近6か月の契約期間内で欠測も含む。demo1@example.test が Admin、2 が Manager、3〜5 が Member。開発専用の共通パスワードを個別ソルト付き Argon2id で保存する。

## 管理と検証

[設定](http://localhost:3000/settings) を Admin で開くとユーザーの追加・権限変更・停止・再開と組織名の変更ができる。全ロールでテーマを変更できる。

開発環境を起動してから `sh scripts/qa.sh` で一時環境のテストを実行する。手順と前提は [運用メモ](operations.md) を参照。以下の個別 E2E は開発 DB に検証履歴を残すため、通常は上記の一括テストを使用する。

## 検証

```sh
docker compose exec api go test ./...
docker compose exec web npm run check
docker compose run --rm --no-deps migrate psql -f /sql/seeds/coverage.sql
docker run --rm --network none -v "$PWD/database:/sql:ro" -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine sh -c 'docker-entrypoint.sh postgres >/tmp/init.log 2>&1 & sh /sql/test.sh'
```

coverage.sql は当日投入したデモの評価帯を確認する参照計算。最後のコマンドは独立した一時コンテナで初期化・再適用・組織分離・ロールバック・再構築を確認する。

## 顧客管理と認証

[ログイン](http://localhost:3000/login) で組織コード demo、demo1@example.test、初回投入時の .env の DEMO_PASSWORD を入力する。顧客一覧は企業名・顧客側担当者名・メールの部分一致と、契約状況・CS担当者・プラン・業界の完全一致を組み合わせる。企業名・月額・更新日の見出しで並べ替える。設定画面でテーマを端末に保存する。

Admin と Manager は全顧客を管理し、Member は自分が主担当の顧客を登録・閲覧・編集できる。削除と担当変更は Manager 以上。担当変更は未完了タスク・工程にも反映する。削除は論理削除で、過去の契約履歴を残す。既存の有効契約の金額・席数・プラン変更は当日から新しい期間として保存する。Admin は設定画面で組織名と所属を管理する。

### 開発用の認証設計

Go が8時間のセッションと所属を毎回照合する。Cookie はローカル HTTP 用で、HTTPS 配下では APP_ORIGIN に公開元を厳密に設定する。更新は Origin とセッション由来の CSRF トークンで検証する。ログインは10分の固定窓でメールごと10回（成功でメール別の回数をリセット）、接続元ごと60回（成功も含む）。開発用単一プロセスのメモリで管理し、Next.js 経由では接続元が共有される。ログイン成功・既知の所属での認証失敗と顧客変更は監査に記録する。実装範囲は [OpenAPI](openapi.json) を参照。

### デモ環境の追加テスト

```sh
docker compose exec -e TEST_DEMO=1 api go test -count=1 ./...
docker compose exec web npm run check
docker compose exec web npx vitest run tests/format.test.ts
docker compose exec web apk add --no-cache chromium
sed -n 's/^DEMO_PASSWORD=//p' .env | docker compose exec -T web sh -c 'read -r DEMO_PASSWORD; export DEMO_PASSWORD; npx playwright test tests/phase2.spec.ts'
```

Chromium は web コンテナ再作成時に再導入する。E2E はデモに検証企業を登録して論理削除するため監査履歴と削除済みレコードが残る。組織分離テストの一時データはロールバックする。

## 導入支援と活動記録

- [オンボーディング](http://localhost:3000/onboarding) で導入中・完了・期限超過を絞り込み、企業名から8工程の編集画面を開く。各工程の鉛筆ボタンで担当・状態・期限・完了日・メモを更新する。対象外を分母から除き、すべて対象外なら「対象なし」とする。
- 顧客詳細の「活動履歴」からメール・電話・Web会議・訪問・問い合わせ・社内メモを記録する。実施日時は日本時間。社内メモは最終連絡日に含めない。活動は実施日時の新しい順に並び、最新5件を概要にも表示する。
- [タスク](http://localhost:3000/tasks) から対象顧客を選んで登録する。担当は顧客の主担当に固定。未完了かつ日本時間で前日以前が期限のものを「期限超過」と表示する。左端のチェックで完了・未着手を切り替える。完了日の省略時は当日を記録し、完了を取り消すと空欄に戻す。
- 活動・タスクの削除は確認後にレコードを削除し、操作の監査記録を残す。顧客の論理削除とは挙動が異なる。

### 設計・検証

担当変更や顧客削除との競合を避けるため、更新時は同一トランザクションで権限範囲内の親顧客をロックし、関連データと監査ログを更新する。進捗・超過は PostgreSQL の集計で判定する。横断画面の検索・絞り込みは現状のデモ規模に合わせ、権限内のデータを取得して画面側で行う。件数が増える場合はサーバー側のページングを追加する。

「デモ環境の追加テスト」の手順で Chromium を導入後に実行する。デモ組織に作る検証顧客はテスト終了時に論理削除する。

```sh
sed -n 's/^DEMO_PASSWORD=//p' .env | docker compose exec -T web sh -c 'read -r DEMO_PASSWORD; export DEMO_PASSWORD; npx playwright test tests/phase2.spec.ts tests/phase3.spec.ts --workers=1'
```

## 利用状況と分析

[ダッシュボード](http://localhost:3000/dashboard) ではカード、月別グラフの各月、ヘルス分布を選択して対象顧客に移動できる。率は分子の顧客を表示する。期限超過はタスクの件数で、遷移先では企業別にまとめる。契約・MRR と新規契約は当月を含む6か月分を表示。過去月は月末、当月は本日が基準。削除済み企業は過去月のみ匿名で表示し、担当範囲は現在の主担当で判定する。

[利用状況分析](http://localhost:3000/usage) は有効な所属の閲覧範囲で前日の数値を表示する。企業名から詳細に移動し、日別・週別（月曜始まり）・月別を切り替える。人数は各期間末の値を使い、ログイン・機能回数は欠測のない期間だけ合算。進行中の期間は前日まで。MAU 前月比は完了した2か月の月末を比較する。

### CSV 取込

顧客詳細の「利用状況」から対象の ID 入りテンプレートを取得する。UTF-8、最大5 MiB・1万件。次の例の ID と日付は対象顧客に合わせて変更する。

```csv
customer_id,metric_date,dau,wau,mau,logins,last_login,features
顧客ID,2026-12-19,2,5,9,4,2026-12-19,"{""report"":3,""export"":1}"
```

前日以前の未登録日を指定する。最終ログイン日が不明なら空欄、機能別の回数がなければ {} を指定する。DAU、WAU、MAU は日次・直近7日・直近30日のユニーク人数を事前に集計して渡す。顧客の混在、不正値、既存日との重複があれば全行を取り消す。重複日の上書きと自動連携は未実装。

### 評価と検証

[設計ルール](data.md) を Go の backend/cmd/api/health.go に実装。顧客・工程・活動・タスク・利用データの変更と同じトランザクションで当日分を保存する。API 起動時と以後1分ごとに当日の未作成レコードを補う。初回 seed 後や日付変更時は反映まで時間差がある。ルール変更時は version を上げて履歴を区別する。デモデータは静的で、翌日以降は前日分を追加しなければ未評価になる。

「デモ環境の追加テスト」の手順で Chromium を導入してから実行する。テストはデモ組織に一時顧客を作り、終了時に論理削除する。

```sh
docker compose exec -T api sh -c 'TEST_DEMO=1 go test -count=1 ./... && go vet ./...'
docker compose exec -T web npm run check
sed -n 's/^DEMO_PASSWORD=//p' .env | docker compose exec -T web sh -c 'read -r DEMO_PASSWORD; export DEMO_PASSWORD; npx playwright test tests/phase4.spec.ts --reporter=line'
```
