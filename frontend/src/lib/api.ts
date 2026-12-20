export type Member = { id: string; name: string };
export type User = Member & {
  role: "Member" | "Admin" | "Manager";
  csrf: string;
};
export const statuses = {
  active: "契約中",
  draft: "下書き",
  ended: "終了",
  cancelled: "取消",
};
export type Customer = {
  id: string;
  name: string;
  industry: string;
  employees: number | null;
  goal: string;
  challenges: string;
  notes: string;
  owner_id: string;
  owner: string;
  contact: string;
  email: string;
  phone: string | null;
  plan: string;
  status: keyof typeof statuses;
  starts_on: string;
  renews_on: string | null;
  ends_on: string | null;
  monthly_yen: number;
  seats: number;
  progress: number | null;
  last_contact: string | null;
  recent:
    | {
        subject: string;
        body: string;
        occurred_at: string;
        next_action: string;
      }[]
    | null;
};
export type Result = {
  items: Customer[];
  total: number;
  page: number;
  page_size: number;
};
export async function api<T>(
  path: string,
  method = "GET",
  data?: unknown,
  csrf?: string,
): Promise<T> {
  const r = await fetch("/api/v1/" + path, {
    method,
    cache: "no-store",
    headers: {
      "Content-Type": data instanceof File ? "text/csv" : "application/json",
      "X-CSRF-Token": csrf ?? "",
    },
    body: data instanceof File ? data : JSON.stringify(data),
  });
  if (r.status === 401 && path !== "auth/login") {
    location.replace("/login");
    throw Error("ログインが必要です");
  }
  if (!r.ok) {
    const err = await r.json().catch(() => null);
    throw Error(err?.message ?? "サーバーに接続できません");
  }
  return r.status === 204 ? (undefined as T) : await r.json();
}
export const yen = (n: number) => "¥" + Number(n).toLocaleString("ja-JP");
