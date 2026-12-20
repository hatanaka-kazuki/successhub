# データモデル

```mermaid
erDiagram
  organizations ||--o{ organization_members : has
  users ||--o{ organization_members : joins
  organization_members ||--o{ sessions : authenticates
  organization_members ||--o{ customers : owns
  customers ||--o{ customer_contacts : has
  customers ||--o{ contracts : signs
  organizations ||--o{ onboarding_templates : defines
  onboarding_templates ||--|{ onboarding_steps : orders
  onboarding_steps ||--o{ customer_onboarding_steps : initializes
  customers ||--o{ customer_onboarding_steps : tracks
  customers ||--o{ activities : records
  customers ||--o{ tasks : schedules
  customers ||--o{ usage_metrics : measures
  customers ||--o{ health_scores : receives
  organization_members ||--o{ activities : logs
  organization_members ||--o{ tasks : handles
  organization_members ||--o{ customer_onboarding_steps : manages
  organization_members ||--o{ audit_logs : performs
  organizations ||--o{ usage_imports : receives
  usage_imports o|--o{ usage_metrics : supplies
  organizations {
    uuid id PK
    text code UK
    text name
    text timezone
  }
  users {
    uuid id PK
    text email UK
    text password_hash
    text name
  }
  organization_members {
    uuid id PK
    uuid organization_id FK
    uuid user_id FK
    text role
    boolean enabled
  }
  sessions {
    uuid id PK
    uuid member_id FK
    text token_hash UK
    timestamptz expires_at
  }
  customers {
    uuid id PK
    uuid owner_id FK
    text name
    text industry
    int employees
    text goal
    text challenges
    text notes
    timestamptz deleted_at
  }
  customer_contacts {
    uuid id PK
    uuid customer_id FK
    text name
    text email
    text phone
    boolean is_primary
  }
  contracts {
    uuid id PK
    uuid customer_id FK
    text plan
    date starts_on
    date renews_on
    date ends_on
    text status
    bigint monthly_yen
    int seats
  }
  onboarding_templates {
    uuid id PK
    text name
    int version
  }
  onboarding_steps {
    uuid id PK
    uuid template_id FK
    int position
    text name
  }
  customer_onboarding_steps {
    uuid id PK
    uuid customer_id FK
    uuid step_id FK
    uuid assignee_id FK
    text status
    date due_on
    date completed_on
    text memo
  }
  activities {
    uuid id PK
    uuid customer_id FK
    uuid member_id FK
    text kind
    timestamptz occurred_at
    text subject
    text body
    text next_action
  }
  tasks {
    uuid id PK
    uuid customer_id FK
    uuid assignee_id FK
    text title
    text priority
    text status
    date due_on
    date completed_on
    text detail
  }
  usage_imports {
    uuid id PK
    uuid member_id FK
    text source
    int row_count
  }
  usage_metrics {
    uuid id PK
    uuid customer_id FK
    uuid import_id FK
    date metric_date
    int dau
    int wau
    int mau
    int logins
    date last_login
    jsonb features
  }
  health_scores {
    uuid id PK
    uuid customer_id FK
    date scored_on
    int score
    jsonb breakdown
    int rule_version
  }
  audit_logs {
    uuid id PK
    uuid member_id FK
    text action
    uuid target_id
    text result
  }
```

## 整合性

図では共通列を省略。全表に created_at / updated_at、organizations・users 以外に organization_id を持つ。組織内参照は (organization_id, id) の UNIQUE と複合 FK で強制。担当者はすべて所属 ID。所属は組織・ユーザーで一意。監査は追記専用。主連絡先は企業ごと最大1人。

索引は組織を先頭に顧客の担当・名称、活動の企業・日時降順、未完了タスクの期限、契約期間に設定。企業とステップ、企業と利用日、企業と評価日・ルール版は各組み合わせで一意。テンプレートは版を固定。金額・件数は非負、席数は正、状態は CHECK 制約。契約期間は排他制約で重複禁止。変更日は旧期間を閉じ新期間を作成。完了時のみ完了日を保持。

## 指標の定義

- 時刻は timestamptz、業務日付は日本時間。当日または過去月末を D とし、開始日 ≤ D < 終了日（NULL は継続）の確定契約を対象にする。更新予定日は終了日と区別。取消・下書きは除外。削除時は当日で契約を閉じ、過去分は保持。契約社数は企業の重複を除き、MRR は月額円の合計。年払いは税抜年額÷12を四捨五入して登録。一時費用なし。新規は初回契約開始月に1回のみ。過去の一覧では削除済みを匿名表示。
- オンボーディング進捗 p は完了数÷対象外を除く件数。全件対象外は算出不可。契約中かつ算出可能な企業のうち p=1 の割合が完了率、p<1 が導入中。期限超過は今日より前が期限の未完了タスク数（一覧では顧客を重複排除）。全タスクを権限内で集計。
- 前日までの日次データを使用。アクティブ率は前日の MAU が既知の契約企業のうち MAU>0 の割合。欠測社数も表示。分母ゼロは「—」。WAU/MAU は直近7/30日のユニーク数を入力し、週・月は期末値、ログイン・機能回数は期間合計。前月比は直近完了月とその前月の差÷前々月値。欠測・基準ゼロは「—」。
- CSV は UTF-8、customer_id,metric_date,dau,wau,mau,logins,last_login,features の順。日付は YYYY-MM-DD、features は機能名→日次回数の JSON。5MB・1万行まで。担当範囲、日付、非負整数、DAU≤WAU≤MAU、重複を検証。空の最終ログインは不明。全行検証後に一括登録、既存日との衝突は拒否し行番号を返す。別顧客の混入禁止。
- Go で毎日および関連更新時に再計算。利用 30×min(MAU÷席数,1)、導入 25×p、ログイン 20×max(0,1−経過日数÷30)、社内メモを除いた最終接触 15×max(0,1−経過日数÷60)、タスク max(0,10−5×期限超過数)。タスクなしは超過0。合算後に四捨五入。重み・閾値は版管理し入力値、理由、項目点を保存。
- 前日利用・席数・進捗・ログイン日・接触日の不足時は score=NULL と欠測理由を保存。80以上 Healthy、60以上 Normal、40以上 Warning、残り At Risk。高リスクは At Risk のみ。分布は契約中の企業で未評価も独立表示。
