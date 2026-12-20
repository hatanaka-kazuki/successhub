import { test, expect } from "@playwright/test";
test.use({
  launchOptions: { executablePath: "/usr/bin/chromium" },
  baseURL: process.env.TEST_ORIGIN ?? "http://localhost:3000",
});
test("導入工程・活動・タスクと担当範囲", async ({ page, request }) => {
  test.setTimeout(150000);
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => console.log(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) console.log(r.status(), r.url().split("?")[0]);
  });
  const origin = process.env.TEST_ORIGIN ?? "http://localhost:3000";
  const login = async (client: typeof request, i: number) => {
    const response = await client.post("/api/v1/auth/login", {
      headers: { origin },
      data: {
        organization_code: "demo",
        email: "demo" + i + "@example.test",
        password: process.env.DEMO_PASSWORD,
      },
    });
    expect(response.status()).toBe(200);
    return { origin, "X-CSRF-Token": (await response.json()).csrf };
  };
  const headers = await login(page.request, 1);
  const name = "導入検証" + Date.now();
  const add = await page.request.post("/api/v1/customers", {
    headers,
    data: {
      name,
      contact: "デモ",
      email: "cs@example.test",
      starts_on: "2026-01-01",
      seats: 5,
      monthly_yen: 8000,
      plan: "Test",
      status: "active",
    },
  });
  expect(add.status()).toBe(201);
  const id = (await add.json()).id,
    base = "/api/v1/customers/" + id;
  const get = async (path: string) => (await page.request.get(path)).json();
  const tab = (name: string) =>
    page.locator(".tabs").getByText(name, { exact: true }).click();
  const dialog = page.locator("dialog[open]");
  const save = async () => {
    await dialog.getByText("保存", { exact: true }).click();
    await expect(dialog).toHaveCount(0, { timeout: 10000 });
  };
  try {
    await page.goto("/customers/" + id + "?tab=onboarding");
    const rows = page.locator(".work article");
    await expect(rows).toHaveCount(8, { timeout: 35000 });
    for (const [index, status, progress] of [
      [0, "done", "13%"],
      [1, "excluded", "14%"],
    ] as const) {
      await rows.nth(index).getByLabel("編集").click();
      await dialog.locator('[name="status"]').selectOption(status);
      await save();
      await expect(page.locator(".meter")).toContainText(progress);
    }
    await tab("活動履歴");
    await page.getByText("活動を記録").click();
    await dialog.locator('[name="kind"]').selectOption("internal");
    await dialog.locator('[name="subject"]').fill("検証メモ");
    await save();
    await expect(rows).toContainText("検証メモ");
    expect((await get(base)).last_contact).toBeNull();
    await rows.getByLabel("編集").click();
    await dialog.locator('[name="kind"]').selectOption("web");
    await save();
    expect((await get(base)).last_contact).toBeTruthy();
    await tab("タスク");
    await page.getByText("タスクを追加").click();
    await dialog.locator('[name="title"]').fill("検証期限");
    await dialog.locator('[name="due_on"]').fill("2020-01-01");
    await save();
    await expect(rows).toContainText("期限超過");
    const task = (await get("/api/v1/tasks?customer_id=" + id))[0];
    const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
    const url = "/api/v1/tasks/" + task.id;
    expect(
      (
        await page.request.patch(url, { headers, data: { due_on: today } })
      ).status(),
    ).toBe(200);
    expect((await get("/api/v1/tasks?customer_id=" + id))[0].overdue).toBe(
      false,
    );
    expect(
      (
        await page.request.patch(url, {
          headers,
          data: { due_on: "2020-01-01" },
        })
      ).status(),
    ).toBe(200);
    const member = await login(request, 3);
    expect(
      (
        await request.patch("/api/v1/tasks/" + task.id, {
          headers: member,
          data: { status: "done" },
        })
      ).status(),
    ).toBe(404);
    expect(await (await request.get(base + "/activities")).json()).toEqual([]);
    await request.post("/api/v1/auth/logout", { headers: member });
    await rows.getByLabel("完了にする").click();
    await expect(rows).toContainText("完了日");
    await rows.getByLabel("完了を取り消す").click();
    await expect(rows).toContainText("期限超過");
    await page.locator("nav").getByText("タスク", { exact: true }).click();
    await expect(page.locator("h1")).toHaveText("タスク", { timeout: 20000 });
    await page.getByLabel("絞り込み検索").fill(name);
    await expect(rows).toHaveCount(1);
    await rows.getByLabel("削除").click();
    await dialog.getByText("削除する").click();
    await expect(rows).toHaveCount(0);
    await page.locator("nav").getByText("オンボーディング").click();
    await expect(page.locator("h1")).toHaveText("オンボーディング", {
      timeout: 20000,
    });
    await page.getByLabel("絞り込み検索").fill(name);
    await expect(page.locator("tbody")).toContainText("14%");
    await page.getByText(name).click();
    await expect(rows).toHaveCount(8);
    await tab("活動履歴");
    await rows.getByLabel("削除").click();
    await dialog.getByText("削除する").click();
    await expect(rows).toHaveCount(0);
    const steps = await get(base + "/onboarding");
    for (const step of steps)
      expect(
        (
          await page.request.patch(base + "/onboarding/" + step.id, {
            headers,
            data: { status: "excluded" },
          })
        ).status(),
      ).toBe(200);
    expect((await get(base)).progress).toBeNull();
  } finally {
    expect((await page.request.delete(base, { headers })).status()).toBe(204);
    await page.request.post("/api/v1/auth/logout", { headers });
  }
});
