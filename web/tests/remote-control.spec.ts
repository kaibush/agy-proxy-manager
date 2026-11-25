import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = { ok: true };
    if (path === "/api/auth/status") data = { initialized: true };
    else if (path === "/api/status")
      data = {
        version: "0.3.0",
        running: true,
        nodes: 0,
        sources: 0,
        verified: 0,
        selected: "",
        port: 7900,
        active_jobs: 0,
      };
    else if (
      [
        "/api/nodes",
        "/api/sources",
        "/api/jobs",
        "/api/slots",
        "/api/slots/usage",
      ].includes(path)
    )
      data = [];
    else if (path === "/api/events") {
      await route.fulfill({
        contentType: "text/event-stream",
        body: ": heartbeat\n\n",
      });
      return;
    }
    await route.fulfill({ json: data });
  });
});

const profiles = () =>
  ["agy1", "agy2", "agy3"].map((name, index) => ({
    name,
    port: 7901 + index,
    node: "Example / A",
    current_node: "Example / A",
    home: `/var/lib/agy-profiles/${name}`,
    controller_available: true,
    listening: true,
    credential: "present",
    process_observable: true,
    sessions: 0,
    daemons: 0,
    proxy_mismatches: 0,
    remote_control: {
      name: `original-${name}`,
      unit: `agy-remote-${name}.service`,
      state: "stopped",
      managed: false,
      available: true,
      enabled: false,
    },
  }));

test("starts, renames and stops one profile without changing the others", async ({
  page,
}) => {
  const rows = profiles();
  const requests: { path: string; body: unknown }[] = [];
  await page.route("**/api/slots/status", (route) =>
    route.fulfill({ json: rows }),
  );
  await page.route("**/api/slots/*/remote-control/*", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = route.request().postDataJSON();
    requests.push({ path, body });
    const profile = rows.find((row) => path.includes(`/slots/${row.name}/`))!;
    const stop = path.endsWith("/stop");
    profile.remote_control = {
      ...profile.remote_control,
      name: stop ? profile.remote_control.name : body.name,
      state: stop ? "stopped" : "running",
      managed: true,
      enabled: !stop,
    };
    profile.daemons = stop ? 0 : 1;
    await route.fulfill({ json: profile.remote_control });
  });
  await page.goto("/profiles");
  const cards = page.locator(".profile-status-card");
  await expect(cards).toHaveCount(3);
  const card = cards.filter({
    has: page.getByRole("heading", { name: "agy2", exact: true }),
  });
  await expect(card.getByLabel("agy2 服务名称")).toHaveValue("original-agy2");
  await card.getByLabel("agy2 服务名称").fill("我的 AGY 工作机");
  await card.getByRole("button", { name: "启动", exact: true }).click();
  await expect(card.getByText("运行中", { exact: true })).toBeVisible();
  expect(requests).toEqual([
    {
      path: "/api/slots/agy2/remote-control/start",
      body: { name: "我的 AGY 工作机" },
    },
  ]);
  await expect(
    card.getByRole("button", { name: "启动", exact: true }),
  ).toBeDisabled();
  await expect(
    cards
      .filter({ has: page.getByRole("heading", { name: "agy1", exact: true }) })
      .getByText("已停止", { exact: true }),
  ).toBeVisible();
  await card.getByLabel("agy2 服务名称").fill("新服务名称");
  // A poll must not erase an unfinished edit.
  await page.waitForResponse((response) =>
    response.url().endsWith("/api/slots/status"),
  );
  await expect(card.getByLabel("agy2 服务名称")).toHaveValue("新服务名称");
  await card.getByRole("button", { name: "重启", exact: true }).click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1]).toEqual({
    path: "/api/slots/agy2/remote-control/restart",
    body: { name: "新服务名称" },
  });
  await card.getByRole("button", { name: "停止", exact: true }).click();
  await expect(card.getByText("已停止", { exact: true })).toBeVisible();
  expect(requests[2]).toEqual({
    path: "/api/slots/agy2/remote-control/stop",
    body: {},
  });
  await expect(card.getByLabel("agy2 服务名称")).toHaveValue("新服务名称");
  await page.reload();
  await expect(page.getByLabel("agy2 服务名称")).toHaveValue("新服务名称");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("shows failure and preserves the editable name while blocking duplicate clicks", async ({
  page,
}) => {
  await page.route("**/api/slots/status", (route) =>
    route.fulfill({ json: profiles().slice(0, 1) }),
  );
  let release: (() => void) | undefined;
  let requests = 0;
  await page.route("**/api/slots/*/remote-control/*", async (route) => {
    requests++;
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    await route.fulfill({
      status: 400,
      json: { error: "远程服务启动失败，请检查 systemd 状态" },
    });
  });
  await page.goto("/profiles");
  const card = page.locator(".profile-status-card");
  await card.getByLabel("agy1 服务名称").fill("保留此名称");
  await card.getByRole("button", { name: "启动", exact: true }).click();
  await expect(
    card.getByRole("button", { name: "启动", exact: true }),
  ).toBeDisabled();
  await expect(card.getByLabel("agy1 服务名称")).toBeDisabled();
  await expect.poll(() => requests).toBe(1);
  release!();
  await expect(card.getByRole("alert")).toHaveText(
    "远程服务启动失败，请检查 systemd 状态",
  );
  await expect(card.getByLabel("agy1 服务名称")).toHaveValue("保留此名称");
  await expect(
    card.getByRole("button", { name: "启动", exact: true }),
  ).toBeEnabled();
});

test("disables management when credentials, proxy or systemd are unavailable", async ({
  page,
}) => {
  const rows = profiles();
  rows[0].credential = "missing";
  rows[1].listening = false;
  rows[2].remote_control.available = false;
  await page.route("**/api/slots/status", (route) =>
    route.fulfill({ json: rows }),
  );
  await page.goto("/profiles");
  await expect(
    page
      .locator(".profile-remote-control")
      .getByRole("button", { name: "启动", exact: true }),
  ).toHaveCount(3);
  for (const button of await page
    .locator(".profile-remote-control")
    .getByRole("button", { name: "启动", exact: true })
    .all())
    await expect(button).toBeDisabled();
});
