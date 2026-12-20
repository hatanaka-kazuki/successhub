# SuccessHub

BtoB SaaS のカスタマーサクセス担当者が、支援の必要な顧客を見つけ、利用状況を確認し、次の対応を記録するための Web アプリです。架空の顧客 50 社と 6 か月分の利用データで試せます。

[3 分で試すデモ](docs/portfolio.md) · [設計](docs/README.md) · [ER 図と指標の定義](docs/data.md) · [OpenAPI](docs/openapi.json) · [テストと運用](docs/operations.md)

![7つのKPI、月別MRR・新規契約数、ヘルススコア分布を表示したダッシュボード](docs/images/dashboard.png)

## どの顧客を先に支援するか

画面例では契約中の 48 社のうち、前日の利用データがあるのは 39 社。うち 30 社がアクティブなので、アクティブ顧客率は **76.9%（30 / 39）** です。残る 9 社は欠測として表示します。

1. **支援候補を絞る**　ダッシュボードで「解約高リスク」を選ぶと、スコアが 40 点未満の企業を確認できます。データが足りず評価できない企業は「未評価」に分けています。
2. **理由を調べる**　顧客詳細で利用率、導入進捗、最終ログイン、最終連絡、期限超過タスクの得点と根拠を確認します。
3. **対応を決める**　未完了の研修があれば、打ち合わせの内容と次回アクションを記録し、期限付きのタスクを作成します。

| 利用状況分析 | オンボーディング |
| --- | --- |
| [![利用人数が0の顧客と未評価の顧客を区別した一覧](docs/images/usage.png)](docs/images/usage.png) | [![対象外の工程を除いた完了数と進捗率の一覧](docs/images/onboarding.png)](docs/images/onboarding.png) |
| DAU・WAU・MAU、契約席数、利用率を比較 | 標準 8 工程の進捗と直近の期限を確認 |

## ローカルで試す

Docker Compose v2 以降、OpenSSL、POSIX シェルを使用します。リポジトリのルートで実行してください。ホストへの Go、Node.js、PostgreSQL のインストールは不要です。

```sh
sh scripts/init-env.sh
docker compose up -d web
docker compose run --rm seed
docker compose logs --tail 15 web
```

初回は依存関係の取得に数分かかります。環境変数の生成スクリプトは既存の `.env` を保持します。シードも既存のデモ組織を上書きしません。

[ログイン画面](http://localhost:3000/login) で組織コード `demo` と、初回投入時の `.env` にある `DEMO_PASSWORD` を使用します。

| ロール | デモ用メール | 操作範囲 |
| --- | --- | --- |
| Admin | `demo1@example.test` | 組織設定・ユーザー管理を含む全機能 |
| Manager | `demo2@example.test` | 組織内の全顧客、担当変更、分析 |
| Member | `demo3@example.test` | 自分が主担当の顧客と関連業務 |

停止は `docker compose stop`、再開は `docker compose up -d web` です。デモデータは投入日の前日までです。日付が変わると未評価が増えるため、必要に応じて [CSV 取込](docs/guide.md#csv-取込) で追加してください。

## 実装の見どころ

| 設計上の課題 | 実装 |
| --- | --- |
| 月額変更後も過去月の MRR を再現する | [契約期間の重複を防ぐ PostgreSQL 制約](database/migrations/001.up.sql) と [月末基準の集計](backend/cmd/api/dashboard.go) |
| スコアの変化を説明できるようにする | [Go の評価ルール](backend/cmd/api/health.go) で入力値、項目別得点、理由、ルールの版を保存 |
| CSV の部分登録を防ぐ | [対象顧客と全行を検証](backend/cmd/api/usage.go)し、重複時には取り込み全体をロールバック |
| 担当外の情報を表示しない | [セッションの所属確認](backend/cmd/api/auth.go)、担当範囲を絞る SQL、組織 ID を含む複合外部キー |

画面は Next.js App Router、React、TypeScript、Tailwind CSS、shadcn/ui、Recharts で構成しています。Go と chi が REST API を提供し、PostgreSQL に保存します。[構成図](docs/README.md#アーキテクチャ) と [画面遷移図](docs/screens.md) も参照できます。

## テスト

開発環境の起動後に実行します。リポジトリの検査には Python 3.9 以上と Git が必要です。

```sh
sh scripts/check-repo.sh
sh scripts/qa.sh
```

一時 DB と API を使い、Go テスト、静的解析、Vitest、Next.js 本番ビルド、型チェック、Chromium での 5 シナリオを実行します。[CI の定義](.github/workflows/ci.yml) · [検証記録](docs/plan.md) · [開発手順](CONTRIBUTING.md)

## 対象範囲

ローカルで動くポートフォリオ用 MVP です。画面の数値は架空データによる例です。ヘルススコアは支援の優先順位を決めるためのルールで、実際の解約確率を表すものではありません。外部公開に向けた権限分離、認証、監視などは [運用上の課題](docs/operations.md#公開前の課題) にまとめています。
