import { test, expect, type APIRequestContext } from "@playwright/test";
const origin = process.env.TEST_ORIGIN;
test.skip(origin !== "http://localhost:3100", "使い捨て QA 環境のみ");
test.use({
  baseURL: origin,
  launchOptions: { executablePath: "/usr/bin/chromium" },
});
test("組織設定・所属管理・権限とセッション", async ({ page, request }) => {
  test.setTimeout(150000);
  const password = process.env.DEMO_PASSWORD!;
  async function login(client: APIRequestContext, email: string) {
    const r = await client.post("/api/v1/auth/login", {
      headers: { origin: origin! },
      data: { organization_code: "demo", email, password },
    });
    expect(r.status()).toBe(200);
    return { origin: origin!, "X-CSRF-Token": (await r.json()).csrf };
  }
  const admin = await login(page.request, "demo1@example.test");
  const manager = await login(request, "demo2@example.test");
  for (const path of ["users", "settings"]) {
    expect((await request.get("/api/v1/" + path)).status()).toBe(403);
    expect(
      (
        await request.patch(
          "/api/v1/" + path + (path === "users" ? "/x" : ""),
          { headers: manager, data: {} },
        )
      ).status(),
    ).toBe(403);
  }
  const users = await (await page.request.get("/api/v1/users")).json();
  expect(users).toHaveLength(5);
  expect(users[0]).not.toHaveProperty("password_hash");
  const update = (id: string, data: object) =>
    page.request.patch("/api/v1/users/" + id, { headers: admin, data });
  expect(
    (
      await update(users.find((u: { role: string }) => u.role === "Admin").id, {
        role: "Member",
      })
    ).status(),
  ).toBe(409);
  expect(
    (
      await update(
        users.find((u: { customers: number }) => u.customers > 0).id,
        { enabled: false },
      )
    ).status(),
  ).toBe(409);
  const response = await page.goto("/settings");
  expect(response?.headers()["x-frame-options"]).toBe("DENY");
  await page.getByLabel("組織名").fill("検証チーム");
  await page.getByRole("button", { name: "組織名を保存" }).click();
  await expect(page.getByRole("status")).toContainText("組織名を保存しました");
  await page.getByRole("button", { name: "ユーザーを追加" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("表示名").fill("新規担当");
  await dialog.getByLabel("メールアドレス").fill("qa@example.test");
  await dialog.getByLabel("初期パスワード").fill(password);
  await dialog.getByText("保存", { exact: true }).click();
  const edit = page.getByRole("button", { name: "新規担当 の編集" });
  await expect(edit).toBeVisible({ timeout: 20000 });
  await login(request, "qa@example.test");
  await edit.click();
  await dialog.getByLabel("権限").selectOption("Manager");
  await dialog.getByText("保存", { exact: true }).click();
  await expect(
    page.getByRole("row").filter({ hasText: "新規担当" }),
  ).toContainText("Manager");
  expect((await request.get("/api/v1/auth/me")).status()).toBe(401);
  await login(request, "qa@example.test");
  await edit.click();
  await dialog.getByLabel("利用状態").selectOption("false");
  await dialog.getByText("保存", { exact: true }).click();
  await expect(
    page.getByRole("row").filter({ hasText: "新規担当" }),
  ).toContainText("停止中");
  expect((await request.get("/api/v1/auth/me")).status()).toBe(401);
  await edit.click();
  await dialog.getByLabel("利用状態").selectOption("true");
  await dialog.getByText("保存", { exact: true }).click();
  await expect(
    page.getByRole("row").filter({ hasText: "新規担当" }),
  ).toContainText("有効");
  await login(request, "qa@example.test");
  expect((await request.get("/api/v1/users")).status()).toBe(403);
});
test("スマートフォンのレイアウトとテーマ", async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("メールアドレス").fill("demo3@example.test");
  await page.getByLabel("パスワード").fill(process.env.DEMO_PASSWORD!);
  await page.getByRole("button", { name: "ログイン" }).click();
  await page.getByTitle("テーマ切替").click();
  for (const name of [
    "顧客管理",
    "ダッシュボード",
    "利用状況分析",
    "オンボーディング",
    "タスク",
    "設定",
  ]) {
    await page.getByRole("button", { name: "メニュー" }).click();
    await page.locator("nav").getByText(name, { exact: true }).click();
    await expect(page.locator("h1")).toContainText(
      name === "顧客管理" ? "顧客一覧" : name,
      { timeout: 15000 },
    );
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(page.locator("nav")).toBeHidden();
    await expect(
      page.locator("main").getByText(/読み込み中|集計中/),
    ).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      name,
    ).toBeLessThanOrEqual(390);
  }
  await expect(page.getByText("ユーザー管理")).toHaveCount(0);
});
