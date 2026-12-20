# 開発とレビュー

[起動手順](README.md#ローカルで試す) でデモを準備します。テスト、画面例、Issue には架空データだけを使ってください。

| 変更対象 | 主な場所 |
| --- | --- |
| 画面・コンポーネント | `frontend/src/app/`、`frontend/src/components/ui/` |
| API 通信と型 | `frontend/src/lib/api.ts` |
| 認証・業務処理・集計 | `backend/cmd/api/`、`backend/internal/password/` |
| DB とデモデータ | `database/migrations/`、`database/seeds/`、`backend/cmd/seed/` |
| ブラウザテスト | `frontend/tests/` |

1. 変更する業務フロー、対象ロール、期待する動作を明確にします。
2. API の変更は [OpenAPI](docs/openapi.json) とフロント側の型に反映します。DB 変更は既存の履歴を保持し、連番の SQL と `database/up.sql` の適用判定を追加します。
3. Go 変更後は `docker compose restart api` で再起動し、関連テストを追加します。認可に関わる変更は担当外・別組織のケースも確認します。
4. `sh scripts/check-repo.sh` と `sh scripts/qa.sh` を実行し、[PR テンプレート](.github/pull_request_template.md) に結果と未確認点を記載します。

## 共有前の確認

`git status --short` と `git diff --cached` で追加対象を確認します。パスワード、Cookie、実データ、DB バックアップ、端末固有のパスを含めないでください。リポジトリ検査はファイル名やリンクを確認するもので、秘密値の網羅的な検出はできません。脆弱性の再現情報や秘密値は公開 Issue に記載しないでください。
