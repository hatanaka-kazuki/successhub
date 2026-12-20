"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ResponsiveContainer,
  CartesianGrid,
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
} from "recharts";
import {
  ArrowUpRight,
  Users,
  Wallet,
  Route,
  CheckCircle,
  Activity,
  AlertTriangle,
  Clock,
  Upload,
  Download,
} from "lucide-react";
import { api, yen, type Customer, type User } from "../lib/api";
import { Button } from "../components/ui/button";

type Account = {
  name: string;
  id: string;
  owner: string;
  yen: number;
  band: string;
  late: number;
};
type Summary = {
  date: string;
  contracts: number;
  mrr: number;
  onboarding: number;
  completed: number;
  active: number;
  known: number;
  late: number;
  bands: Record<string, number>;
  trend: { month: string; mrr: number; new: number }[];
  items: Account[];
};
type UsageRow = {
  date: string;
  last_day: string;
  dau: number | null;
  wau: number | null;
  mau: number | null;
  seats: number | null;
  logins: number | null;
  last_login: string | null;
  utilization: number | null;
  features: Record<string, number> | null;
};
type UsageData = {
  series: UsageRow[];
  comparison: {
    percent: number | null;
    previous: number | null;
    baseline: number | null;
  };
  last_data: string | null;
};
type CompanyUsage = UsageRow & {
  id: string;
  name: string;
  owner: string;
  score: number | null;
  band: string;
};
type Score = {
  score: number | null;
  band: string;
  factors: {
    name: string;
    points: number | null;
    max: number;
    reason: string;
  }[];
};
const colors: Record<string, string> = {
  Healthy: "#129780",
  Normal: "#4587db",
  Warning: "#d78919",
  "At Risk": "#de5353",
  未評価: "#8492a8",
};
const percent = (n: number | null) => (n == null ? "—" : n + "%");
const ratio = (n: number, d: number) =>
  percent(d ? Math.round((n * 1000) / d) / 10 : null);
function useData<T>(path: string, version = 0) {
  const [data, set] = useState<T>(),
    [error, fail] = useState(""),
    [attempt, retry] = useState(0);
  useEffect(() => {
    let alive = true;
    set(undefined);
    fail("");
    api<T>(path)
      .then((d) => {
        if (alive) set(d);
      })
      .catch((e) => {
        if (alive) fail(e.message);
      });
    return () => {
      alive = false;
    };
  }, [path, version, attempt]);
  return {
    data,
    waiting: error ? (
      <p role="alert">
        {error} <button onClick={() => retry(attempt + 1)}>再試行</button>
      </p>
    ) : (
      <p className="empty">集計中…</p>
    ),
  };
}
function Band({ name }: { name: string }) {
  return (
    <span className="band">
      <i style={{ backgroundColor: colors[name] }} />
      {name}
    </span>
  );
}
const tooltip = {
  background: "var(--paper)",
  border: "1px solid var(--line)",
  borderRadius: 10,
  color: "var(--ink)",
};
const axis = {
  tick: { fill: "var(--soft)", fontSize: 11 },
  axisLine: false,
  tickLine: false,
};
function drill(metric: string, month?: string, health?: string) {
  const q = new URLSearchParams({ metric });
  if (month) q.set("month", month);
  if (health) q.set("health", health);
  return "/customers?" + q;
}
export function Dashboard({ query = "" }: { query?: string }) {
  const { data: d, waiting } = useData<Summary>("dashboard?" + query);
  const [search, filter] = useState("");
  if (!d) return waiting;
  const complete = d.completed + d.onboarding;
  const cards = [
    {
      key: "contracts",
      title: "契約顧客数",
      value: d.contracts + " 社",
      icon: Users,
      hint: "有効契約",
    },
    {
      key: "contracts",
      title: "MRR",
      value: yen(d.mrr),
      icon: Wallet,
      hint: "税抜・月額換算",
    },
    {
      key: "onboarding",
      title: "オンボーディング中",
      value: d.onboarding + " 社",
      icon: Route,
      hint: "対象工程あり",
    },
    {
      key: "completed",
      title: "導入完了率",
      value: ratio(d.completed, complete),
      icon: CheckCircle,
      hint: d.completed + " / " + complete + " 社",
    },
    {
      key: "active",
      title: "アクティブ顧客率",
      value: ratio(d.active, d.known),
      icon: Activity,
      hint:
        d.active +
        " / " +
        d.known +
        " 社 ・ 欠測 " +
        (d.contracts - d.known) +
        " 社",
    },
    {
      key: "band",
      title: "解約高リスク",
      value: d.bands["At Risk"] + " 社",
      icon: AlertTriangle,
      hint: "At Risk",
      health: "At Risk",
    },
    {
      key: "late",
      title: "期限超過タスク",
      value: d.late + " 件",
      icon: Clock,
      hint: "未完了・全顧客",
    },
  ];
  if (query) {
    const q = new URLSearchParams(query),
      key = q.get("metric"),
      month = q.get("month");
    const caption =
      key === "new"
        ? "新規契約"
        : key === "band"
          ? q.get("health")
          : key === "completed"
            ? "導入完了"
            : key === "active"
              ? "アクティブ"
              : cards.find((x) => x.key === key)?.title;
    const rows = d.items.filter((x) =>
      x.name.toLowerCase().includes(search.toLowerCase()),
    );
    return (
      <>
        <div className="heading">
          <h1>
            {month} {caption} <em>{rows.length} 社</em>
          </h1>
          <Link href="/dashboard">ダッシュボードへ戻る</Link>
        </div>
        <section className="panel tablebox">
          <div className="filters">
            <div className="search">
              <input
                aria-label="企業名"
                value={search}
                onChange={(e) => filter(e.target.value)}
                placeholder="企業名で検索"
              />
            </div>
            <Link href="/customers">全顧客を表示</Link>
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>企業名</th>
                  <th>CS担当者</th>
                  <th>月額（月末・当月は本日）</th>
                  {!month && (
                    <>
                      <th>ヘルス</th>
                      <th>期限超過</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((x, i) => (
                  <tr key={x.id || i}>
                    <td>
                      {x.id ? (
                        <Link
                          href={
                            "/customers/" +
                            x.id +
                            (key === "late" ? "?tab=tasks" : "")
                          }
                        >
                          {x.name}
                          <ArrowUpRight />
                        </Link>
                      ) : (
                        x.name
                      )}
                    </td>
                    <td>{x.owner}</td>
                    <td>{yen(x.yen)}</td>
                    {!month && (
                      <>
                        <td>
                          <Band name={x.band} />
                        </td>
                        <td>{x.late} 件</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!rows.length && <p className="empty">該当する顧客はありません</p>}
        </section>
      </>
    );
  }
  return (
    <div className="analytics">
      <div className="heading">
        <h1>ダッシュボード</h1>
        <span>{d.date} 現在 ・ 日本時間</span>
      </div>
      <div className="kpis">
        {cards.map((x) => (
          <Link
            key={x.title}
            className="panel kpi"
            href={drill(x.key, undefined, x.health)}
          >
            <span>
              <x.icon />
              {x.title}
              <ArrowUpRight />
            </span>
            <strong>{x.value}</strong>
            <small>{x.hint}</small>
          </Link>
        ))}
      </div>
      <div className="chartgrid">
        {(["mrr", "new"] as const).map((k) => {
          const revenue = k === "mrr",
            metric = revenue ? "contracts" : "new";
          function jump(index: unknown) {
            const point = d?.trend[Number(index)];
            if (point) location.assign(drill(metric, point.month));
          }
          const axes = (
            <>
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <XAxis
                dataKey="month"
                {...axis}
                tickFormatter={(v) => Number(v.slice(5)) + "月"}
              />
              <YAxis
                {...axis}
                allowDecimals={false}
                tickFormatter={(v) => (revenue ? v / 10000 + "万" : v + "社")}
              />
              <Tooltip
                contentStyle={tooltip}
                formatter={(v) => (revenue ? yen(Number(v)) : v + " 社")}
              />
            </>
          );
          return (
            <section className="panel" key={k}>
              <h2>{revenue ? "月別 MRR" : "月別新規契約数"}</h2>
              <ResponsiveContainer width="100%" height={210}>
                {revenue ? (
                  <AreaChart
                    data={d.trend}
                    onClick={(e) => jump(e.activeTooltipIndex)}
                  >
                    {axes}
                    <Area
                      name="MRR"
                      type="linear"
                      dataKey={k}
                      stroke="#129780"
                      fill="#129780"
                      fillOpacity={0.13}
                      strokeWidth={3}
                      dot={{ r: 4 }}
                    />
                  </AreaChart>
                ) : (
                  <BarChart
                    data={d.trend}
                    onClick={(e) => jump(e.activeTooltipIndex)}
                  >
                    {axes}
                    <Bar
                      name="新規"
                      dataKey={k}
                      fill="#528bd8"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={44}
                    />
                  </BarChart>
                )}
              </ResponsiveContainer>
              <div className="months">
                {d.trend.map((x) => (
                  <Link key={x.month} href={drill(metric, x.month)}>
                    {Number(x.month.slice(5))}月 ↗
                  </Link>
                ))}
              </div>
            </section>
          );
        })}
      </div>
      <section className="panel">
        <h2>ヘルススコア分布</h2>
        <div className="distribution">
          {Object.keys(colors).map((k) => (
            <Link
              key={k}
              aria-label={k}
              style={{
                width: ratio(d.bands[k], d.contracts),
                backgroundColor: colors[k],
              }}
              href={drill("band", undefined, k)}
            />
          ))}
        </div>
        <div className="bands">
          {Object.keys(colors).map((k) => (
            <Link key={k} href={drill("band", undefined, k)}>
              <Band name={k} /> <b>{d.bands[k]} 社</b>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

export function Health({ id }: { id: string }) {
  const { data, waiting } = useData<Score>("customers/" + id + "/health-score");
  if (!data) return waiting;
  return (
    <section className="panel">
      <h2>
        ヘルススコア　{data.score == null ? "" : data.score + " 点"}{" "}
        <Band name={data.band} />
      </h2>
      {data.factors.map((x) => (
        <div key={x.name} className="factor">
          <span>
            {x.name}
            <small>{x.reason}</small>
          </span>
          <b>
            {x.points ?? "—"} / {x.max}
          </b>
        </div>
      ))}
      <small>
        項目ごとの表示は小数第2位まで。合計は丸める前の点数から算出します。
      </small>
    </section>
  );
}
export function UsageList() {
  const { data, waiting } = useData<CompanyUsage[]>("usage");
  const [q, set] = useState(""),
    [band, choose] = useState("");
  if (!data) return waiting;
  const rows = data.filter(
    (x) =>
      (x.name + " " + x.owner).toLowerCase().includes(q.toLowerCase()) &&
      (!band || band === x.band),
  );
  return (
    <>
      <div className="heading">
        <h1>
          利用状況分析 <em>{rows.length} 社</em>
        </h1>
        <span>前日時点 ・ 企業名から CSV 取込</span>
      </div>
      <section className="panel tablebox">
        <div className="filters">
          <div className="search">
            <input
              placeholder="企業名・担当者"
              aria-label="検索"
              value={q}
              onChange={(e) => set(e.target.value)}
            />
          </div>
          <select
            aria-label="ヘルス"
            value={band}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">すべてのヘルス</option>
            {Object.keys(colors).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  "企業名",
                  "DAU",
                  "WAU",
                  "MAU",
                  "契約席数",
                  "利用率",
                  "ヘルススコア",
                  "最終ログイン",
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.id}>
                  <td>
                    <Link href={"/customers/" + x.id + "?tab=usage"}>
                      {x.name}
                      <ArrowUpRight />
                    </Link>
                  </td>
                  <td>{x.dau ?? "—"}</td>
                  <td>{x.wau ?? "—"}</td>
                  <td>{x.mau ?? "—"}</td>
                  <td>{x.seats ?? "—"}</td>
                  <td>{percent(x.utilization)}</td>
                  <td>
                    <Band name={x.band} /> {x.score}
                  </td>
                  <td>{x.last_login ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <p className="empty">該当する顧客はありません</p>}
      </section>
    </>
  );
}

export function Usage({ c, user }: { c: Customer; user: User }) {
  const [interval, set] = useState("day"),
    [version, update] = useState(0),
    [busy, pending] = useState(false),
    [error, fail] = useState(""),
    [notice, done] = useState("");
  const path = "customers/" + c.id + "/usage";
  const { data, waiting } = useData<UsageData>(
    path + "?interval=" + interval,
    version,
  );
  const header =
    "customer_id,metric_date,dau,wau,mau,logins,last_login,features";
  async function upload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      file = new FormData(form).get("csv");
    if (!(file instanceof File)) return;
    fail("");
    done("");
    pending(true);
    try {
      if (file.size > 5 * 1024 * 1024)
        throw Error("5MB 以内のファイルを選択してください");
      const result = await api<{ count: number }>(
        path + "/import",
        "POST",
        file,
        user.csrf,
      );
      done(result.count + " 件を登録しました");
      form.reset();
      update((v) => v + 1);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      pending(false);
    }
  }
  const last = data?.series.at(-1);
  return (
    <div className="analytics">
      <section className="panel">
        <div className="heading">
          <h2>利用データ</h2>
          <div className="tabs">
            {Object.entries({ day: "日別", week: "週別", month: "月別" }).map(
              ([k, v]) => (
                <button
                  className={interval === k ? "selected" : ""}
                  key={k}
                  onClick={() => set(k)}
                >
                  {v}
                </button>
              ),
            )}
          </div>
        </div>
        {data && last ? (
          <>
            <div className="numbers">
              {Object.entries({
                DAU: last.dau,
                WAU: last.wau,
                MAU: last.mau,
                契約席数: last.seats,
                利用率: percent(last.utilization),
                "MAU 前月比": percent(data.comparison.percent),
                最終ログイン: last.last_login,
              }).map(([k, v]) => (
                <div key={k}>
                  <small>{k}</small>
                  <b>{v ?? "—"}</b>
                </div>
              ))}
            </div>
            <p>
              前日（{last.last_day}）時点 ・ 最終データ{" "}
              {data.last_data ?? "未登録"} ・
              前月比は直近の完了月とその前月を比較
            </p>
            <ResponsiveContainer width="100%" height={252}>
              <LineChart data={data.series}>
                <CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis
                  dataKey="last_day"
                  {...axis}
                  tickFormatter={(v) => v.slice(5)}
                  minTickGap={22}
                />
                <YAxis {...axis} width={40} />
                <Tooltip contentStyle={tooltip} />
                <Legend />
                {["dau", "wau", "mau"].map((k, i) => (
                  <Line
                    key={k}
                    name={k.toUpperCase()}
                    dataKey={k}
                    stroke={["#df9225", "#528bd8", "#129780"][i]}
                    strokeWidth={2}
                    dot={interval === "month"}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
            <p>
              人数は各期間の最終日、回数は期間合計。欠測を含む合計は「—」です。
            </p>
            <div className="scroll history">
              <table>
                <thead>
                  <tr>
                    {[
                      "期末",
                      "DAU",
                      "WAU",
                      "MAU",
                      "利用率",
                      "ログイン回数",
                      "機能別回数",
                    ].map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[...data.series].reverse().map((x) => (
                    <tr key={x.date}>
                      <td>{x.last_day}</td>
                      <td>{x.dau ?? "—"}</td>
                      <td>{x.wau ?? "—"}</td>
                      <td>{x.mau ?? "—"}</td>
                      <td>{percent(x.utilization)}</td>
                      <td>{x.logins ?? "—"}</td>
                      <td>
                        {x.features
                          ? Object.entries(x.features)
                              .map(([name, n]) => name + " " + n)
                              .join(" ・ ") || "記録なし"
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          waiting
        )}
      </section>
      <section className="panel">
        <h2>CSV インポート</h2>
        <p>
          顧客 ID　<code>{c.id}</code>
        </p>
        <p>
          UTF-8 ・ 最大 5 MB / 10,000 件。前日までの未登録日のみ指定できます。
        </p>
        <a
          className="template"
          download="usage.csv"
          href={
            "data:text/csv;charset=utf-8," +
            encodeURIComponent(header + "\r\n" + c.id + ",,,,,,,{}\r\n")
          }
        >
          <Download />
          テンプレートを取得
        </a>
        <form className="upload" onSubmit={upload}>
          <input
            type="file"
            aria-label="CSV ファイル"
            name="csv"
            required
            accept=".csv,text/csv"
          />
          <Button disabled={busy}>
            <Upload />
            {busy ? "取込中…" : "一括登録"}
          </Button>
        </form>
        {error && <p role="alert">{error}</p>}
        {notice && (
          <p role="status" className="toast">
            {notice}
          </p>
        )}
      </section>
    </div>
  );
}
