"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { UserPlus, Pencil } from "lucide-react";
import { api, type User } from "../lib/api";
import { Button } from "../components/ui/button";

type Account = Pick<User, "id" | "role" | "name"> & {
  enabled: boolean;
  email: string;
  customers: number;
};
type Organization = { code: string; name: string; timezone: string };

export function Admin({ user }: { user: User }) {
  const [list, show] = useState<Account[]>([]),
    [org, setOrg] = useState<Organization>();
  const [version, reload] = useState(0),
    [busy, setBusy] = useState(false),
    [error, fail] = useState(""),
    [message, notify] = useState("");
  const [target, choose] = useState<Account>(),
    dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    let live = true;
    Promise.all([api<Organization>("settings"), api<Account[]>("users")])
      .then(([o, l]) => {
        if (live) {
          setOrg(o);
          show(l);
        }
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [version]);
  function open(account?: Account) {
    fail("");
    notify("");
    choose(account);
    dialog.current?.showModal();
  }
  function close() {
    dialog.current?.close();
    dialog.current?.querySelector("form")?.reset();
    fail("");
  }
  async function save(e: FormEvent<HTMLFormElement>, settings = false) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    const payload =
      settings || !target
        ? data
        : { role: data.role, enabled: data.enabled === "true" };
    setBusy(true);
    fail("");
    notify("");
    try {
      await api(
        settings ? "settings" : target ? "users/" + target.id : "users",
        settings || target ? "PATCH" : "POST",
        payload,
        user.csrf,
      );
      if (
        !settings &&
        target?.id === user.id &&
        (data.role !== user.role || data.enabled === "false")
      ) {
        location.replace("/login");
        return;
      }
      close();
      notify(
        settings
          ? "組織名を保存しました"
          : target
            ? "ユーザーを更新しました"
            : "ユーザーを追加しました",
      );
      reload((v) => v + 1);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {message && (
        <p role="status" className="toast">
          {message}
        </p>
      )}
      {error && !dialog.current?.open && (
        <p role="alert">
          {error}{" "}
          <button
            onClick={() => {
              fail("");
              reload((v) => v + 1);
            }}
          >
            再読み込み
          </button>
        </p>
      )}
      {!org ? (
        !error && <p className="empty">読み込み中…</p>
      ) : (
        <>
          <section className="panel">
            <h2>組織設定</h2>
            <form className="org" onSubmit={(e) => save(e, true)}>
              <label>
                組織名
                <input
                  key={org.name}
                  name="name"
                  maxLength={100}
                  required
                  defaultValue={org.name}
                />
              </label>
              <Button disabled={busy}>組織名を保存</Button>
            </form>
            <small>
              組織コード　{org.code}　 /　{org.timezone}
            </small>
          </section>
          <section className="panel tablebox">
            <div className="heading">
              <h2>
                ユーザー管理 <small>{list.length} 名</small>
              </h2>
              <Button onClick={() => open()}>
                <UserPlus />
                ユーザーを追加
              </Button>
            </div>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    {["ユーザー", "権限", "担当顧客", "状態", "操作"].map(
                      (k) => (
                        <th key={k}>{k}</th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {list.map((m) => (
                    <tr key={m.id}>
                      <td>
                        {m.name}
                        {m.id === user.id && "（自分）"}
                        <small>{m.email}</small>
                      </td>
                      <td>{m.role}</td>
                      <td>{m.customers} 社</td>
                      <td>
                        <span
                          className={"badge " + (m.enabled ? "active" : "")}
                        >
                          {m.enabled ? "有効" : "停止中"}
                        </span>
                      </td>
                      <td>
                        <button
                          aria-label={m.name + " の編集"}
                          onClick={() => open(m)}
                        >
                          <Pencil />
                          編集
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
      <dialog
        ref={dialog}
        className="panel workform"
        aria-labelledby="action"
        onCancel={(e) => {
          e.preventDefault();
          if (!busy) close();
        }}
      >
        <form key={target?.id ?? "new"} onSubmit={(e) => save(e)}>
          <h2 id="action">
            {target ? target.name + " の編集" : "ユーザーを追加"}
          </h2>
          {!target && (
            <>
              <label>
                表示名
                <input name="name" required maxLength={100} />
              </label>
              <label>
                メールアドレス
                <input
                  name="email"
                  type="email"
                  autoComplete="off"
                  required
                  maxLength={254}
                />
              </label>
              <label>
                初期パスワード
                <input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={16}
                  required
                />
              </label>
              <small>16文字以上。メールは自動送信されません。</small>
            </>
          )}
          <label>
            権限
            <select name="role" defaultValue={target?.role ?? "Member"}>
              <option>Member</option>
              <option>Manager</option>
              <option>Admin</option>
            </select>
          </label>
          {target && (
            <>
              <label>
                利用状態
                <select name="enabled" defaultValue={String(target.enabled)}>
                  <option value="true">有効</option>
                  <option value="false">停止中</option>
                </select>
              </label>
              <p>
                変更するとこのユーザーのセッションが終了します。停止する前に担当顧客と未完了の導入工程を引き継いでください。
              </p>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button disabled={busy} type="button" onClick={close}>
              キャンセル
            </button>
            <Button disabled={busy}>{busy ? "保存中…" : "保存"}</Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
