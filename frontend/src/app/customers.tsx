"use client";
import { useEffect, useState, useRef, type FormEvent } from "react";
import { Dashboard, Health, Usage } from "./analytics";
import { Work } from "./work";
import Link from "next/link";
import {
  Plus,
  Search,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Trash2,
  Building2,
} from "lucide-react";
import { Button } from "../components/ui/button";
import {
  api,
  statuses,
  yen,
  type Customer,
  type User,
  type Member,
  type Result,
} from "../lib/api";

function Status({ c }: { c: Customer }) {
  return <span className={"badge " + c.status}>{statuses[c.status]}</span>;
}
function StatusOptions() {
  return Object.entries(statuses).map(([k, v]) => (
    <option key={k} value={k}>
      {v}
    </option>
  ));
}
function Owners({ members }: { members: Member[] }) {
  return members.map((m) => (
    <option value={m.id} key={m.id}>
      {m.name}
    </option>
  ));
}
export function List({ members }: { members: Member[] }) {
  const [query, set] = useState<string>(),
    [result, show] = useState<Result>(),
    [error, fail] = useState("");
  useEffect(() => {
    set(location.search.slice(1));
  }, []);
  useEffect(() => {
    if (query === undefined || new URLSearchParams(query).has("metric")) return;
    let alive = true;
    show(undefined);
    fail("");
    const timeout = setTimeout(
      () =>
        api<Result>("customers?" + query)
          .then((r) => {
            if (alive) show(r);
          })
          .catch((e) => {
            if (alive) fail(e.message);
          }),
      200,
    );
    return () => {
      alive = false;
      clearTimeout(timeout);
    };
  }, [query]);
  const q = new URLSearchParams(query);
  function update(key: string, value: string) {
    if (value) q.set(key, value);
    else q.delete(key);
    if (key !== "page") q.delete("page");
    history.replaceState(null, "", "/customers?" + q);
    set(q.toString());
  }
  function sort(key: string, label: string) {
    return (
      <button
        onClick={() => update("sort", q.get("sort") === key ? "-" + key : key)}
      >
        {label}
        {q.get("sort") === key ? (
          " ↑"
        ) : q.get("sort") === "-" + key ? (
          " ↓"
        ) : (
          <ArrowUpDown size={13} />
        )}
      </button>
    );
  }
  if (query === undefined) return null;
  if (q.has("metric")) return <Dashboard query={query} />;
  return (
    <>
      <div className="heading">
        <h1>
          顧客一覧 <em>{result?.total ?? "…"} 社</em>
        </h1>
        <Button asChild>
          <Link href="/customers/new">
            <Plus />
            顧客を登録
          </Link>
        </Button>
      </div>
      <section className="panel tablebox">
        <div className="filters">
          <div className="search">
            <Search />
            <input
              aria-label="検索"
              placeholder="企業名・担当者・メールで検索"
              value={q.get("q") ?? ""}
              onChange={(e) => update("q", e.target.value)}
            />
          </div>
          <select
            aria-label="契約状況"
            value={q.get("status") ?? ""}
            onChange={(e) => update("status", e.target.value)}
          >
            <option value="">すべての契約状況</option>
            <StatusOptions />
          </select>
          <select
            aria-label="CS担当者"
            value={q.get("owner_id") ?? ""}
            onChange={(e) => update("owner_id", e.target.value)}
          >
            <option value="">すべての担当者</option>
            <Owners members={members} />
          </select>
          {["industry", "plan"].map((k, i) => (
            <input
              key={k}
              aria-label={i ? "プラン" : "業界"}
              placeholder={i ? "プラン" : "業界"}
              value={q.get(k) ?? ""}
              onChange={(e) => update(k, e.target.value)}
            />
          ))}
          <button
            onClick={() => {
              history.replaceState(null, "", "/customers");
              set("");
            }}
          >
            クリア
          </button>
        </div>
        {error ? (
          <p role="alert">{error}</p>
        ) : !result ? (
          <p className="empty">読み込み中…</p>
        ) : !result.total ? (
          <p className="empty">該当する顧客がありません</p>
        ) : (
          <>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>{sort("name", "企業名")}</th>
                    <th>契約状況</th>
                    <th>プラン</th>
                    <th>{sort("monthly_yen", "月額")}</th>
                    <th>{sort("renews_on", "更新日")}</th>
                    <th>CS担当者</th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <Link href={"/customers/" + c.id}>
                          <Building2 />
                          <span>
                            {c.name}
                            <small>{c.industry}</small>
                          </span>
                        </Link>
                      </td>
                      <td>
                        <Status c={c} />
                      </td>
                      <td>{c.plan}</td>
                      <td>{yen(c.monthly_yen)}</td>
                      <td>{c.renews_on || "—"}</td>
                      <td>{c.owner}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pager">
              <span>
                全 {result.total} 社中{" "}
                {(result.page - 1) * result.page_size + 1} –{" "}
                {Math.min(result.page * result.page_size, result.total)} 社
              </span>
              <button
                aria-label="前へ"
                disabled={result.page <= 1}
                onClick={() => update("page", String(result.page - 1))}
              >
                <ChevronLeft />
              </button>
              {result.page}
              <button
                aria-label="次へ"
                disabled={result.page * result.page_size >= result.total}
                onClick={() => update("page", String(result.page + 1))}
              >
                <ChevronRight />
              </button>
            </div>
          </>
        )}
      </section>
    </>
  );
}
function done(msg: string, path: string) {
  sessionStorage.setItem("notice", msg);
  location.assign(path);
}
export function Editor({
  user,
  members,
  c,
}: {
  user: User;
  members: Member[];
  c?: Customer;
}) {
  const [error, fail] = useState(""),
    [busy, set] = useState(false),
    [status, change] = useState<string>(c?.status ?? "active");
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    set(true);
    const data: Record<string, unknown> = Object.fromEntries(
      new FormData(e.currentTarget),
    );
    for (const k of ["employees", "seats", "monthly_yen"])
      data[k] = Number(data[k]);
    try {
      const r = await api<{ id: string }>(
        c ? "customers/" + c.id : "customers",
        c ? "PATCH" : "POST",
        data,
        user.csrf,
      );
      done("顧客情報を保存しました", "/customers/" + r.id);
    } catch (e) {
      fail((e as Error).message);
      set(false);
    }
  }
  function field(
    k: keyof Customer,
    label: string,
    type = "text",
    required = false,
  ) {
    return (
      <label>
        {label}
        {required ? " *" : ""}
        <input
          type={type}
          name={k}
          required={required}
          defaultValue={String(c?.[k] ?? "")}
          min={type === "number" ? (k === "seats" ? 1 : 0) : undefined}
        />
      </label>
    );
  }
  return (
    <>
      <h1>{c ? "顧客を編集" : "顧客を登録"}</h1>
      <form className="panel editor" onSubmit={save}>
        <h2>基本情報</h2>
        {field("name", "企業名", "text", true)}
        {field("industry", "業界")}
        {field("employees", "従業員数", "number")}
        <label>
          CS担当者
          <select name="owner_id" defaultValue={c?.owner_id ?? user.id}>
            <Owners members={members} />
          </select>
        </label>
        {field("contact", "顧客側担当者", "text", true)}
        {field("email", "メールアドレス", "email", true)}
        {field("phone", "電話番号", "tel")}
        <h2>契約情報</h2>
        {field("plan", "契約プラン", "text", true)}
        <label>
          契約状況
          <select
            name="status"
            value={status}
            onChange={(e) => change(e.target.value)}
          >
            <StatusOptions />
          </select>
        </label>
        {field("starts_on", "契約開始日", "date", true)}
        {field("renews_on", "契約更新日", "date")}
        {status === "ended" && field("ends_on", "契約終了日", "date", true)}
        {field("monthly_yen", "月額契約金額（円）", "number", true)}
        {field("seats", "契約ユーザー数", "number", true)}
        <h2>支援メモ</h2>
        {(["goal", "challenges", "notes"] as const).map((k, i) => (
          <label key={k}>
            {["導入目的", "課題", "備考"][i]}
            <textarea name={k} defaultValue={c?.[k] ?? ""} />
          </label>
        ))}
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <Link href={c ? "/customers/" + c.id : "/customers"}>キャンセル</Link>
          <Button disabled={busy}>保存</Button>
        </div>
      </form>
    </>
  );
}
export function Profile({
  c,
  user,
  members,
  refresh,
}: {
  c: Customer;
  user: User;
  members: Member[];
  refresh: (c: Customer) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, fail] = useState(""),
    [tab, select] = useState("概要");
  const tabs: Record<string, string> = {
    overview: "概要",
    onboarding: "オンボーディング",
    usage: "利用状況",
    activities: "活動履歴",
    tasks: "タスク",
  };
  const key = Object.keys(tabs).find((k) => tabs[k] === tab) ?? "overview";
  useEffect(() => {
    const sync = () =>
      select(
        tabs[new URLSearchParams(location.search).get("tab") ?? "overview"] ??
          "概要",
      );
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  async function remove() {
    try {
      await api("customers/" + c.id, "DELETE", undefined, user.csrf);
      done("顧客を削除しました", "/customers");
    } catch (e) {
      fail((e as Error).message);
    }
  }
  const activity = (
    <section className="panel">
      <h2>最近の活動</h2>
      {c.recent?.map((a, i) => (
        <p key={i}>
          {a.occurred_at.slice(0, 10)}　{a.subject}　{a.body}
        </p>
      )) ?? "活動はありません"}
    </section>
  );
  const progress = (
    <section className="panel">
      <h2>オンボーディング</h2>
      {c.progress == null ? (
        "対象なし"
      ) : (
        <>
          {c.progress}% <progress value={c.progress} max={100} />
        </>
      )}
    </section>
  );
  return (
    <>
      <div className="heading">
        <h1>
          {c.name} <Status c={c} />
        </h1>
        <div className="actions">
          <Button asChild>
            <Link href={"/customers/" + c.id + "/edit"}>
              <Pencil />
              編集
            </Link>
          </Button>
          {user.role !== "Member" && (
            <button
              className="danger"
              onClick={() => dialog.current?.showModal()}
            >
              <Trash2 />
              削除
            </button>
          )}
        </div>
      </div>
      <div className="tabs">
        {["概要", "オンボーディング", "利用状況", "活動履歴", "タスク"].map(
          (t) => (
            <button
              key={t}
              className={t === tab ? "selected" : ""}
              onClick={() => {
                select(t);
                history.pushState(
                  null,
                  "",
                  "?tab=" + Object.keys(tabs).find((k) => tabs[k] === t),
                );
              }}
            >
              {t}
            </button>
          ),
        )}
      </div>
      {tab === "概要" ? (
        <div className="details">
          <section className="panel">
            <h2>基本情報</h2>
            <dl>
              {Object.entries({
                業界: c.industry,
                従業員数: c.employees,
                CS担当者: c.owner,
                顧客側担当者: c.contact,
                メール: c.email,
                電話番号: c.phone,
                導入目的: c.goal,
                課題: c.challenges,
                備考: c.notes,
              }).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v ?? "—"}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="panel">
            <h2>契約情報</h2>
            <dl>
              {Object.entries({
                契約プラン: c.plan,
                月額: yen(c.monthly_yen),
                契約ユーザー数: c.seats,
                開始日: c.starts_on,
                更新日: c.renews_on,
                終了日: c.ends_on,
                最終連絡日: c.last_contact,
                次回アクション: c.recent?.[0]?.next_action,
              }).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v ?? "—"}</dd>
                </div>
              ))}
            </dl>
          </section>
          <Health id={c.id} />
          {progress}
          {activity}
        </div>
      ) : key === "activities" || key === "tasks" || key === "onboarding" ? (
        <Work
          key={key}
          kind={key}
          c={c}
          members={members}
          user={user}
          refresh={refresh}
        />
      ) : (
        <Usage c={c} user={user} />
      )}
      <dialog ref={dialog} className="panel">
        <h2>{c.name} を削除しますか？</h2>
        <p>一覧から非表示になり、有効な契約は終了します。</p>
        {error && <p role="alert">{error}</p>}
        <div className="actions mt-6">
          <button onClick={() => dialog.current?.close()}>キャンセル</button>
          <button className="danger" onClick={remove}>
            削除する
          </button>
        </div>
      </dialog>
    </>
  );
}
