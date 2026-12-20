import { test, expect } from "@playwright/test";
test.use({
  launchOptions: { executablePath: "/usr/bin/chromium" },
  baseURL: process.env.TEST_ORIGIN ?? "http://localhost:3000",
});
test("KPI・顧客導線・CSVの原子性・ヘルス再評価", async ({ page, request }) => {
  test.setTimeout(210000);
  page.setDefaultTimeout(35000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const origin = process.env.TEST_ORIGIN ?? "http://localhost:3000",
    client = page.request;
  async function login(api: typeof client, i: number) {
    const a = await api.post("/api/v1/auth/login", {
      headers: { origin },
      data: {
        organization_code: "demo",
        email: "demo" + i + "@example.test",
        password: process.env.DEMO_PASSWORD,
      },
    });
    expect(a.status()).toBe(200);
    return { origin, "X-CSRF-Token": (await a.json()).csrf };
  }
  const headers = await login(client, 1);
  async function get(path: string) {
    const r = await client.get("/api/v1/" + path);
    expect(r.status()).toBe(200);
    return r.json();
  }
  const d = await get("dashboard");
  for (const [metric, count] of Object.entries({
    contracts: d.contracts,
    onboarding: d.onboarding,
    completed: d.completed,
    active: d.active,
  })) {
    expect((await get("dashboard?metric=" + metric)).items.length).toBe(count);
  }
  for (const [band, count] of Object.entries(d.bands))
    expect(
      (await get("dashboard?metric=band&health=" + encodeURIComponent(band)))
        .items.length,
    ).toBe(count);
  const sum = (items: Record<string, number>[], field: string) =>
    items.reduce((n, x) => n + x[field], 0);
  expect(sum((await get("dashboard?metric=late")).items, "late")).toBe(d.late);
  for (const t of d.trend) {
    expect(
      sum(
        (await get("dashboard?metric=contracts&month=" + t.month)).items,
        "yen",
      ),
    ).toBe(t.mrr);
    expect(
      (await get("dashboard?metric=new&month=" + t.month)).items.length,
    ).toBe(t.new);
  }
  await page.goto("/dashboard");
  await expect(page.locator(".kpi")).toHaveCount(7, { timeout: 60000 });
  await expect(page.locator(".recharts-surface").first()).toBeVisible();
  await page.locator(".kpi").filter({ hasText: "解約高リスク" }).click();
  await expect(page.locator("h1")).toContainText("At Risk", { timeout: 20000 });
  await expect(page.locator("tbody tr")).toHaveCount(d.bands["At Risk"]);
  await page.locator("nav").getByText("利用状況分析").click();
  await expect(page.locator("h1")).toContainText("利用状況分析", {
    timeout: 20000,
  });
  await page.locator("tbody a").first().click();
  await expect(page.getByText("CSV インポート", { exact: true })).toBeVisible({
    timeout: 20000,
  });
  for (const name of ["週別", "月別", "日別"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.locator(".history")).toBeVisible();
  }
  await page.getByText("概要", { exact: true }).click();
  await expect(page.locator(".factor")).toHaveCount(5);
  const day = (n: number) =>
    new Date(Date.now() + (9 - 24 * n) * 3600000).toISOString().slice(0, 10);
  const create = await client.post("/api/v1/customers", {
    headers,
    data: {
      name: "利用検証" + Date.now(),
      contact: "窓口",
      email: "demo@example.test",
      plan: "Team",
      seats: 5,
      starts_on: day(0),
      monthly_yen: 1234,
      status: "active",
    },
  });
  expect(create.status()).toBe(201);
  const id = (await create.json()).id,
    base = "customers/" + id;
  const head =
    "customer_id,metric_date,dau,wau,mau,logins,last_login,features\n";
  const line = (n: number) =>
    [id, day(n), 1, 2, 5, 4, day(n), '"{""export"":2}"'].join(",") + "\n";
  const csv = "/api/v1/" + base + "/usage/import";
  const post = (data: string) =>
    client.post(csv, {
      headers: { ...headers, "Content-Type": "text/csv" },
      data: head + data,
    });
  try {
    const member = await login(request, 3);
    expect(
      (
        await request.post(csv, { headers: member, data: head + line(1) })
      ).status(),
    ).toBe(404);
    expect(
      (await request.get("/api/v1/" + base + "/health-score")).status(),
    ).toBe(404);
    await request.post("/api/v1/auth/logout", { headers: member });
    expect((await get(base + "/health-score")).score).toBeNull();
    expect(
      (
        await client.post("/api/v1/" + base + "/activities", {
          headers,
          data: {
            kind: "email",
            occurred_at: new Date(Date.now() - 60000).toISOString(),
            subject: "連絡",
          },
        })
      ).status(),
    ).toBe(201);
    expect((await post(line(2) + "bad\n")).status()).toBe(422);
    expect((await get(base + "/usage")).last_data).toBeNull();
    await page.goto("/" + base + "?tab=usage");
    await page
      .getByLabel("CSV ファイル")
      .setInputFiles({
        name: "demo.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(head + line(1)),
      });
    const result = page.waitForResponse(
      (r) => r.url().endsWith(csv) && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "一括登録" }).click();
    expect((await result).status()).toBe(201);
    await expect(page.getByText("1 件を登録しました")).toBeVisible({
      timeout: 20000,
    });
    expect((await get(base + "/health-score")).score).toBeGreaterThan(0);
    expect((await post(line(2) + line(1))).status()).toBe(409);
    const data = await get(base + "/usage");
    expect(data.series.at(-2).mau).toBeNull();
    expect(data.series.at(-1).features.export).toBe(2);
    expect(errors).toEqual([]);
  } finally {
    expect((await client.delete("/api/v1/" + base, { headers })).status()).toBe(
      204,
    );
    await client.post("/api/v1/auth/logout", { headers });
  }
});
