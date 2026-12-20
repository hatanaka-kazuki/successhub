"use client";
import { useState, useEffect, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import {
  Layers,
  Users,
  Settings,
  LogOut,
  Moon,
  Sun,
  LayoutDashboard,
  ChartColumn,
  ClipboardCheck,
  Route,
  Menu,
  X,
  ArrowRight,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { api, type Member, type User, type Customer } from "../lib/api";
import { Admin } from "./admin";
import { Work } from "./work";
import { Dashboard, UsageList } from "./analytics";
import { List, Profile, Editor } from "./customers";

function Brand() {
  return (
    <strong className="brand">
      <Layers />
      SuccessHub
    </strong>
  );
}
function Login() {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(
        "auth/login",
        "POST",
        Object.fromEntries(new FormData(e.currentTarget)),
      );
      location.replace("/customers");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <main className="signin">
      <form className="panel" onSubmit={login}>
        <Brand />
        <h1>ログイン</h1>
        <label>
          組織コード
          <input name="organization_code" required defaultValue="demo" />
        </label>
        <label>
          メールアドレス
          <input type="email" autoComplete="username" required name="email" />
        </label>
        <label>
          パスワード
          <input
            type="password"
            autoComplete="current-password"
            required
            name="password"
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <Button disabled={busy}>
          {busy ? "確認中…" : "ログイン"}
          <ArrowRight />
        </Button>
      </form>
    </main>
  );
}
export default function Workspace() {
  const path = usePathname(),
    [, section, id, mode] = path.split("/");
  const [user, setUser] = useState<User>(),
    [members, setMembers] = useState<Member[]>([]),
    [dark, setDark] = useState(false),
    [open, setOpen] = useState(false),
    [error, setError] = useState(""),
    [record, setRecord] = useState<Customer>(),
    [toast, setToast] = useState("");
  function theme(on: boolean) {
    setDark(on);
    document.documentElement.classList.toggle("dark", on);
    localStorage.setItem("theme", on ? "dark" : "light");
  }
  useEffect(() => {
    theme(localStorage.getItem("theme") === "dark");
    setOpen(false);
    setError("");
    setRecord(undefined);
    if (section === "login") return;
    let alive = true;
    const msg = sessionStorage.getItem("notice");
    if (msg) {
      setToast(msg);
      sessionStorage.removeItem("notice");
      setTimeout(() => setToast(""), 3000);
    }
    Promise.all([
      api<User>("auth/me"),
      api<Member[]>("members"),
      id && id !== "new" ? api<Customer>("customers/" + id) : undefined,
    ])
      .then(([u, m, c]) => {
        if (alive) {
          setUser(u);
          setMembers(m);
          setRecord(c);
        }
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [path, id, section]);
  useEffect(() => {
    if (!open) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [open]);
  if (section === "login") return <Login />;
  if (error)
    return (
      <main className="signin">
        <div className="panel">
          <p role="alert">{error}</p>
          <button onClick={() => location.reload()}>再試行</button>
          <a href="/customers">顧客一覧へ戻る</a>
        </div>
      </main>
    );
  if (!user) return <main className="signin">読み込み中…</main>;
  const settings = section === "settings";
  return (
    <div className="shell">
      {open && (
        <button
          aria-label="閉じる"
          className="mask"
          onClick={() => setOpen(false)}
        />
      )}
      <aside className={open ? "open" : ""}>
        <Brand />
        <small>ワークスペース</small>
        <nav aria-label="メイン" onClick={() => setOpen(false)}>
          <Link
            href="/dashboard"
            className={section === "dashboard" ? "current" : ""}
          >
            <LayoutDashboard />
            ダッシュボード
          </Link>
          <Link
            href="/customers"
            className={section === "customers" ? "current" : ""}
          >
            <Users />
            顧客管理
          </Link>
          <Link
            href="/onboarding"
            className={section === "onboarding" ? "current" : ""}
          >
            <Route />
            オンボーディング
          </Link>
          <Link href="/tasks" className={section === "tasks" ? "current" : ""}>
            <ClipboardCheck />
            タスク
          </Link>
          <Link href="/usage" className={section === "usage" ? "current" : ""}>
            <ChartColumn />
            利用状況分析
          </Link>
          <Link className={settings ? "current" : ""} href="/settings">
            <Settings />
            設定
          </Link>
        </nav>
        <footer>
          <div>
            <b>{user.name}</b>
            <br />
            {user.role}
          </div>
          <button
            title="ログアウト"
            onClick={async () => {
              try {
                await api("auth/logout", "POST", undefined, user.csrf);
                location.replace("/login");
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            <LogOut />
          </button>
        </footer>
      </aside>
      <div className="main">
        <header>
          <button
            className="mobile"
            aria-expanded={open}
            aria-label="メニュー"
            onClick={() => setOpen(!open)}
          >
            {open ? <X /> : <Menu />}
          </button>
          <Link href={"/" + section}>
            {section === "dashboard"
              ? "ダッシュボード"
              : section === "usage"
                ? "利用状況分析"
                : settings
                  ? "設定"
                  : section === "tasks"
                    ? "タスク"
                    : section === "onboarding"
                      ? "オンボーディング"
                      : "顧客管理"}
          </Link>
          {id && (
            <> / {id === "new" ? "新規登録" : mode ? "編集" : "顧客詳細"}</>
          )}
          <button
            title="テーマ切替"
            className="ml-auto"
            onClick={() => theme(!dark)}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
        </header>
        <main className="content">
          {toast && (
            <p className="toast" role="status">
              {toast}
            </p>
          )}
          {section === "dashboard" ? (
            <Dashboard />
          ) : section === "usage" ? (
            <UsageList />
          ) : settings ? (
            <div className="settings">
              <h1>設定</h1>
              <section className="panel">
                <h2>表示テーマ</h2>
                <Button onClick={() => theme(!dark)}>
                  {dark ? "ライト" : "ダーク"}モードに切替
                </Button>
              </section>
              {user.role === "Admin" && <Admin user={user} />}
            </div>
          ) : section === "tasks" || section === "onboarding" ? (
            <Work key={section} kind={section} user={user} members={members} />
          ) : !id ? (
            <List members={members} />
          ) : id === "new" ? (
            <Editor user={user} members={members} />
          ) : record?.id !== id ? (
            "読み込み中…"
          ) : mode === "edit" ? (
            <Editor user={user} members={members} c={record} />
          ) : (
            <Profile
              key={record.id}
              c={record}
              user={user}
              members={members}
              refresh={setRecord}
            />
          )}
        </main>
      </div>
    </div>
  );
}
