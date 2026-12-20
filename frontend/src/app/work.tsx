"use client";
import { useState, useEffect, useRef, type FormEvent } from "react";
import Link from "next/link";
import {
  Plus,
  Pencil,
  Trash2,
  Check,
  Clock3,
  ArrowUpRight,
} from "lucide-react";
import { api, type Customer, type User, type Member } from "../lib/api";
import { Button } from "../components/ui/button";

const statuses = {
  todo: "未着手",
  doing: "対応中",
  done: "完了",
  paused: "保留",
  excluded: "対象外",
};
const priorities = { high: "高", medium: "中", low: "低" };
const kinds = {
  email: "メール",
  phone: "電話",
  web: "Web会議",
  visit: "訪問",
  inquiry: "問い合わせ",
  internal: "社内メモ",
};
type Kind = "onboarding" | "activities" | "tasks";
type Company = Member & {
  owner_id: string;
  owner: string;
  total: number;
  done: number;
  progress: number | null;
  due_on: string | null;
  overdue: boolean;
};
type Schedule = {
  id: string;
  assignee_id: string;
  assignee: string;
  due_on: string | null;
  completed_on: string | null;
  status: keyof typeof statuses;
  overdue: boolean;
};
type Step = Schedule & { name: string; position: number; memo: string | null };
type Task = Schedule & {
  title: string;
  detail: string | null;
  priority: keyof typeof priorities;
  customer: string;
  customer_id: string;
};
type Activity = {
  id: string;
  member_id: string;
  assignee: string;
  kind: keyof typeof kinds;
  subject: string;
  body: string | null;
  next_action: string | null;
  occurred_at: string;
};
type Entry = Step | Task | Activity;
const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([k, v]) => (
    <option key={k} value={k}>
      {v}
    </option>
  ));
function dateTime(value?: string) {
  return new Date((value ? Date.parse(value) : Date.now()) + 9 * 3600000)
    .toISOString()
    .slice(0, 16);
}
function Deadline({ item }: { item: Company | Schedule }) {
  return (
    <span className={item.overdue ? "late" : ""}>
      {item.overdue && (
        <>
          <Clock3 />
          期限超過　
        </>
      )}
      {item.due_on || "期限なし"}
    </span>
  );
}
function Bar({ value }: { value: number | null }) {
  return value == null ? (
    <span>対象なし</span>
  ) : (
    <div className="meter">
      <progress max={100} value={value} />
      <b>{value}%</b>
    </div>
  );
}
type Props = {
  kind: Kind;
  user: User;
  members: Member[];
  c?: Customer;
  refresh?: (c: Customer) => void;
};
export function Work({ kind, user, members, c, refresh }: Props) {
  const [companies, setCompanies] = useState<Company[]>([]),
    [items, setItems] = useState<Entry[]>([]);
  const [loading, load] = useState(true),
    [error, fail] = useState(""),
    [saved, notice] = useState("");
  const [q, search] = useState(""),
    [filter, choose] = useState(""),
    [revision, reload] = useState(0);
  const [editor, edit] = useState<{ row?: Entry; remove?: boolean }>();
  const [busy, pending] = useState(false);
  const board = kind === "onboarding" && !c;
  const path =
    kind === "tasks"
      ? "tasks"
      : c
        ? "customers/" + c.id + "/" + kind
        : "onboarding";
  useEffect(() => {
    let active = true;
    load(true);
    fail("");
    Promise.all([
      c ? Promise.resolve([]) : api<Company[]>("onboarding"),
      board
        ? Promise.resolve([])
        : api<Entry[]>(
            path + (kind === "tasks" && c ? "?customer_id=" + c.id : ""),
          ),
    ])
      .then(([list, rows]) => {
        if (active) {
          setCompanies(list);
          setItems(rows);
        }
      })
      .catch((e) => {
        if (active) fail(e.message);
      })
      .finally(() => {
        if (active) load(false);
      });
    return () => {
      active = false;
    };
  }, [path, board, kind, c?.id, revision]);
  async function change(
    method: string,
    id?: string,
    values?: Record<string, string>,
  ) {
    pending(true);
    fail("");
    notice("");
    try {
      await api(path + (id ? "/" + id : ""), method, values, user.csrf);
      edit(undefined);
      notice(method === "DELETE" ? "削除しました" : "保存しました");
      reload((v) => v + 1);
      if (c && refresh) refresh(await api<Customer>("customers/" + c.id));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      pending(false);
    }
  }
  const match = (v: string) => v.toLowerCase().includes(q.trim().toLowerCase());
  const visible = items.filter((x) =>
    "title" in x
      ? match(x.title + " " + x.customer + " " + x.assignee) &&
        (!filter || (filter === "late" ? x.overdue : x.status === filter))
      : "subject" in x
        ? match(x.subject + " " + x.body) && (!filter || x.kind === filter)
        : true,
  );
  const rows = companies.filter(
    (x) =>
      match(x.name + " " + x.owner) &&
      (!filter ||
        (filter === "late"
          ? x.overdue
          : filter === "done"
            ? x.progress === 100
            : x.progress != null && x.progress < 100)),
  );
  const title =
    kind === "tasks"
      ? "タスク"
      : kind === "activities"
        ? "活動履歴"
        : "オンボーディング";
  function controls(row: Entry) {
    return (
      <div className="tools">
        <button
          aria-label="編集"
          disabled={busy}
          onClick={() => {
            fail("");
            edit({ row });
          }}
        >
          <Pencil />
        </button>
        {kind !== "onboarding" && (
          <button
            aria-label="削除"
            disabled={busy}
            onClick={() => {
              fail("");
              edit({ row, remove: true });
            }}
          >
            <Trash2 />
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="work">
      <div className="heading">
        {c ? <h2>{title}</h2> : <h1>{title}</h1>}
        {kind !== "onboarding" && (
          <Button
            disabled={loading || busy || (!c && !companies.length)}
            onClick={() => {
              fail("");
              edit({});
            }}
          >
            <Plus />
            {kind === "tasks" ? "タスクを追加" : "活動を記録"}
          </Button>
        )}
      </div>
      {saved && !editor && (
        <p role="status" className="toast">
          {saved}
        </p>
      )}
      {error && !editor && (
        <p role="alert">
          {error}{" "}
          <button onClick={() => reload((v) => v + 1)}>再読み込み</button>
        </p>
      )}
      {kind === "onboarding" && c ? (
        <section className="panel">
          <Bar value={c.progress} />
        </section>
      ) : (
        <div className="filters panel">
          <input
            aria-label="絞り込み検索"
            value={q}
            onChange={(e) => search(e.target.value)}
            placeholder={
              board
                ? "企業名・CS担当者"
                : kind === "tasks"
                  ? "タスク名・企業名・担当者"
                  : "件名・対応内容"
            }
          />
          <select
            aria-label="表示条件"
            value={filter}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">すべて</option>
            {kind === "activities"
              ? options(kinds)
              : options(
                  board
                    ? { late: "期限超過", doing: "導入中", done: "完了" }
                    : {
                        late: "期限超過",
                        todo: "未着手",
                        doing: "対応中",
                        done: "完了",
                      },
                )}
          </select>
          <strong>
            {board ? rows.length + " 社" : visible.length + " 件"}
          </strong>
        </div>
      )}
      {loading ? (
        <p className="empty">読み込み中…</p>
      ) : !(board ? rows : visible).length ? (
        <p className="empty">該当するデータはありません</p>
      ) : board ? (
        <section className="panel tablebox scroll">
          <table>
            <thead>
              <tr>
                <th>企業名</th>
                <th>CS担当者</th>
                <th>完了工程</th>
                <th>進捗率</th>
                <th>直近の期限</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.id}>
                  <td>
                    <Link href={"/customers/" + x.id + "?tab=onboarding"}>
                      {x.name}
                      <ArrowUpRight />
                    </Link>
                  </td>
                  <td>{x.owner}</td>
                  <td>
                    {x.done} / {x.total}
                  </td>
                  <td>
                    <Bar value={x.progress} />
                  </td>
                  <td>
                    <Deadline item={x} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        <div className={kind === "activities" ? "timeline" : "worklist"}>
          {visible.map((row) =>
            "subject" in row ? (
              <article key={row.id} className="panel">
                <div className="line">
                  <span className="badge active">{kinds[row.kind]}</span>
                  <time>{dateTime(row.occurred_at).replace("T", " ")} JST</time>
                  <span>{row.assignee}</span>
                  {controls(row)}
                </div>
                <h3>{row.subject}</h3>
                <p>{row.body}</p>
                {row.next_action && (
                  <p className="next">次回アクション　{row.next_action}</p>
                )}
              </article>
            ) : (
              <article
                key={row.id}
                className={"panel " + (row.overdue ? "overdue" : "")}
              >
                <div className="line">
                  {"title" in row ? (
                    <>
                      <button
                        aria-label={
                          row.status === "done"
                            ? "完了を取り消す"
                            : "完了にする"
                        }
                        className={"tick " + row.status}
                        disabled={busy}
                        onClick={() =>
                          change("PATCH", row.id, {
                            status: row.status === "done" ? "todo" : "done",
                          })
                        }
                      >
                        {row.status === "done" && <Check />}
                      </button>
                      <strong>{row.title}</strong>
                      <span className={"priority " + row.priority}>
                        優先度 {priorities[row.priority]}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="number">{row.position}</span>
                      <strong>{row.name}</strong>
                    </>
                  )}
                  <span
                    className={
                      "badge " + (row.status === "done" ? "active" : "")
                    }
                  >
                    {statuses[row.status]}
                  </span>
                  {controls(row)}
                </div>
                <div className="line meta">
                  {"customer" in row && !c && (
                    <Link href={"/customers/" + row.customer_id + "?tab=tasks"}>
                      {row.customer} ↗
                    </Link>
                  )}
                  <span>{row.assignee}</span>
                  <Deadline item={row} />
                  {row.completed_on && <span>完了日 {row.completed_on}</span>}
                </div>
                <p>{"memo" in row ? row.memo : row.detail}</p>
              </article>
            ),
          )}
        </div>
      )}
      {editor && (
        <Form
          {...{ kind, user, members, c, companies, busy, error }}
          {...editor}
          close={() => {
            edit(undefined);
            fail("");
          }}
          change={change}
        />
      )}
    </div>
  );
}
function Form({
  kind,
  user,
  members,
  c,
  companies,
  busy,
  error,
  row,
  remove,
  close,
  change,
}: Props & {
  companies: Company[];
  busy: boolean;
  error: string;
  row?: Entry;
  remove?: boolean;
  close: () => void;
  change: (method: string, id?: string, data?: Record<string, string>) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const task = row && "title" in row ? row : undefined,
    activity = row && "subject" in row ? row : undefined,
    step = row && "memo" in row ? row : undefined;
  const schedule = task ?? step;
  const [status, set] = useState<string>(schedule?.status ?? "todo"),
    [company, pick] = useState(task?.customer_id ?? c?.id ?? companies[0]?.id);
  const owner = c?.owner ?? companies.find((o) => o.id === company)?.owner;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (remove) {
      change("DELETE", row?.id);
      return;
    }
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<
      string,
      string
    >;
    if (data.occurred_at) data.occurred_at += ":00+09:00";
    if (kind === "tasks") data.customer_id = company;
    change(row ? "PATCH" : "POST", row?.id, data);
  }
  const person = (
    <label>
      担当者
      <select
        name={step ? "assignee_id" : "member_id"}
        defaultValue={activity?.member_id ?? step?.assignee_id ?? user.id}
      >
        {members.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <dialog
      className="panel workform"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        <h2>
          {remove
            ? "削除の確認"
            : (step?.name ??
              (kind === "tasks" ? "タスク" : "活動") +
                (row ? "を編集" : "を登録"))}
        </h2>
        {remove ? (
          <p>
            「{task?.title ?? activity?.subject}
            」を削除します。この操作は取り消せません。
          </p>
        ) : kind === "activities" ? (
          <>
            <label>
              活動種別
              <select name="kind" defaultValue={activity?.kind}>
                {options(kinds)}
              </select>
            </label>
            <label>
              実施日時（日本時間）
              <input
                required
                type="datetime-local"
                name="occurred_at"
                defaultValue={dateTime(activity?.occurred_at)}
              />
            </label>
            {person}
            <label>
              件名
              <input name="subject" required defaultValue={activity?.subject} />
            </label>
            <label>
              対応内容
              <textarea name="body" defaultValue={activity?.body ?? ""} />
            </label>
            <label>
              次回アクション
              <input
                name="next_action"
                defaultValue={activity?.next_action ?? ""}
              />
            </label>
          </>
        ) : (
          <>
            {step ? (
              person
            ) : (
              <>
                {!c && !task ? (
                  <label>
                    対象顧客
                    <select
                      required
                      value={company}
                      onChange={(e) => pick(e.target.value)}
                    >
                      {companies.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <strong>{c?.name ?? task?.customer}</strong>
                )}
                <p>担当者　{owner}（顧客の主担当）</p>
                <label>
                  タスク名
                  <input name="title" defaultValue={task?.title} required />
                </label>
                <label>
                  優先度
                  <select
                    name="priority"
                    defaultValue={task?.priority ?? "medium"}
                  >
                    {options(priorities)}
                  </select>
                </label>
              </>
            )}
            <label>
              ステータス
              <select
                value={status}
                name="status"
                onChange={(e) => set(e.target.value)}
              >
                {options(
                  step
                    ? statuses
                    : { todo: "未着手", doing: "対応中", done: "完了" },
                )}
              </select>
            </label>
            <label>
              対応期限
              <input
                type="date"
                name="due_on"
                defaultValue={schedule?.due_on ?? ""}
              />
            </label>
            {status === "done" && (
              <label>
                完了日
                <input
                  type="date"
                  name="completed_on"
                  max={dateTime().slice(0, 10)}
                  defaultValue={
                    schedule?.completed_on ?? dateTime().slice(0, 10)
                  }
                />
              </label>
            )}
            <label>
              {step ? "メモ" : "詳細"}
              <textarea
                name={step ? "memo" : "detail"}
                defaultValue={step?.memo ?? task?.detail ?? ""}
              />
            </label>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button type="button" disabled={busy} onClick={close}>
            キャンセル
          </button>
          <Button disabled={busy} className={remove ? "bg-red-700" : ""}>
            {remove ? "削除する" : "保存"}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
