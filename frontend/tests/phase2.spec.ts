import { test, expect } from "@playwright/test";
test.use({
  launchOptions: { executablePath: "/usr/bin/chromium" },
  baseURL: process.env.TEST_ORIGIN ?? "http://localhost:3000",
});
test("顧客管理と担当範囲", async ({ page, request }) => {
  test.setTimeout(120000);
  page.on("response", (r) => {
    if (r.status() >= 400) console.log(r.status(), r.url().split("?")[0]);
  });
  const password = process.env.DEMO_PASSWORD!;
  await page.goto("/login");
  await page.getByLabel("メールアドレス").fill("demo1@example.test");
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログイン" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(10, { timeout: 40000 });
  await page.getByLabel("次へ").click();
  await expect(page.getByText(/11 – 20/)).toBeVisible();
  await page.getByText("顧客を登録").click();
  const name = "検証企業" + Date.now();
  for (const [k, v] of Object.entries({
    name,
    contact: "検証担当",
    email: "test@example.test",
    plan: "Team",
    starts_on: "2026-01-01",
    monthly_yen: "1000",
    seats: "8",
  }))
    await page.locator('[name="' + k + '"]').fill(v);
  await page.getByText("保存", { exact: true }).click();
  await expect(page.locator("h1")).toContainText(name, { timeout: 15000 });
  const path = "/api/v1" + new URL(page.url()).pathname;
  const origin = process.env.TEST_ORIGIN ?? "http://localhost:3000";
  for (const i of [2, 3]) {
    const auth = await request.post("/api/v1/auth/login", {
      headers: { origin },
      data: {
        organization_code: "demo",
        email: "demo" + i + "@example.test",
        password,
      },
    });
    expect(auth.status()).toBe(200);
    const headers = { origin, "X-CSRF-Token": (await auth.json()).csrf };
    expect((await request.get(path)).status()).toBe(i === 2 ? 200 : 404);
    expect(
      (await request.patch(path, { headers: { origin }, data: {} })).status(),
    ).toBe(403);
    if (i === 3)
      expect((await request.delete(path, { headers })).status()).toBe(403);
    expect(
      (await request.post("/api/v1/auth/logout", { headers })).status(),
    ).toBe(204);
    expect((await request.get(path)).status()).toBe(401);
  }
  await page.getByText("編集", { exact: true }).click();
  await page.locator('[name="name"]').fill(name + "改");
  await page.getByText("保存", { exact: true }).click();
  await expect(page.locator("h1")).toContainText(name + "改");
  await page.getByText("顧客管理", { exact: true }).first().click();
  await page.getByLabel("検索").fill(name);
  await page.getByText(name + "改").click();
  await page.getByText("削除", { exact: true }).click();
  await page.getByText("削除する").click();
  await expect(page.locator("h1")).toContainText("顧客一覧");
  expect((await page.request.get(path)).status()).toBe(404);
  await page.getByTitle("ログアウト").click();
  await expect(page).toHaveURL(/login/);
});
