import { test as base, expect } from "@playwright/test";
import type { Job, ProxyNode, Source } from "../src/api";

interface Workspace {
  nodes: ProxyNode[];
  sources: Source[];
  jobs: Job[];
  deletes: { path: string; body: unknown }[];
}

const test = base.extend<{ workspace: Workspace }>({
  workspace: async ({ page }, use) => {
    const workspace: Workspace = {
      nodes: [
        {
          id: "fixture-a",
          key: "Example / A",
          name: "US A",
          subscription: "Example",
          source_id: 1,
          delay_ms: 100,
          status: "verified",
          model: "fixture",
          checked_at: "2026-01-01T00:00:00Z",
          probed_at: null,
          selected: true,
        },
        {
          id: "fixture-b",
          key: "Example / B",
          name: "Japan B",
          subscription: "Example",
          source_id: 1,
          delay_ms: 20,
          status: "location_restricted",
          model: "fixture",
          checked_at: "2026-01-01T00:00:00Z",
          probed_at: null,
          selected: false,
        },
      ],
      sources: [
        {
          id: 1,
          name: "Example",
          count: 2,
          remote: true,
          updated_at: "2026-01-01T00:00:00Z",
          exclude_pattern: "",
        },
      ],
      jobs: [
        {
          id: "finished-task",
          type: "test",
          status: "succeeded",
          total: 2,
          completed: 2,
          passed: 1,
          error: "",
          created_at: "2026-01-01T00:00:00Z",
          finished_at: "2026-01-01T00:01:00Z",
        },
        {
          id: "cancelled-task",
          type: "probe",
          status: "cancelled",
          total: 2,
          completed: 1,
          passed: 1,
          error: "",
          created_at: "2026-01-01T00:00:00Z",
          finished_at: "2026-01-01T00:01:00Z",
        },
      ],
      deletes: [],
    };
    let authenticated = false;
    const active = (job: Job) =>
      job.status === "queued" || job.status === "running";
    await page.route("**/api/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const method = request.method();
      let data: unknown = { ok: true };
      if (path === "/api/auth/status") data = { initialized: true };
      else if (path === "/api/login") authenticated = true;
      else if (!authenticated) {
        await route.fulfill({
          status: 401,
          json: { error: "authentication required" },
        });
        return;
      } else if (method === "DELETE") {
        const body = request.postData() ? request.postDataJSON() : null;
        workspace.deletes.push({ path, body });
        if (path.startsWith("/api/nodes")) {
          const ids: string[] =
            path === "/api/nodes" ? body.ids : [path.split("/").pop()!];
          workspace.nodes = workspace.nodes.filter(
            (node) => !ids.includes(node.id),
          );
          if (
            !workspace.nodes.some((node) => node.selected) &&
            workspace.nodes.length
          )
            workspace.nodes[0].selected = true;
        } else if (path.startsWith("/api/sources/")) {
          const id = Number(path.split("/").pop());
          workspace.sources = workspace.sources.filter(
            (source) => source.id !== id,
          );
          workspace.nodes = workspace.nodes.filter(
            (node) => node.source_id !== id,
          );
        } else if (path === "/api/jobs")
          workspace.jobs = workspace.jobs.filter(active);
        else if (path.startsWith("/api/jobs/"))
          workspace.jobs = workspace.jobs.filter(
            (job) => job.id !== path.split("/").pop(),
          );
      } else if (path === "/api/slots/status" || path === "/api/slots") {
        data = [];
      } else if (path === "/api/status") {
        data = {
          version: "0.3.0",
          running: workspace.nodes.length > 0,
          nodes: workspace.nodes.length,
          sources: workspace.sources.length,
          verified: workspace.nodes.filter((node) => node.status === "verified")
            .length,
          selected: workspace.nodes.find((node) => node.selected)?.key || "",
          port: 7900,
          active_jobs: workspace.jobs.filter(active).length,
        };
      } else if (path === "/api/nodes") data = workspace.nodes;
      else if (path.startsWith("/api/nodes/"))
        data = {
          node: workspace.nodes.find(
            (node) => node.id === path.split("/").pop(),
          ),
          attempts: [],
        };
      else if (path === "/api/sources")
        data = workspace.sources.map((source) => ({
          ...source,
          count: workspace.nodes.filter((node) => node.source_id === source.id)
            .length,
        }));
      else if (path === "/api/jobs") data = workspace.jobs;
      else if (path === "/api/settings")
        data = {
          core: "mihomo",
          agy: "agy",
          model: "fixture",
          port: 7900,
          controller_port: 17901,
          proxy_bind: "127.0.0.1",
          jobs: 4,
          timeout: 40,
          probe_url: "https://example.test",
        };
      else if (path === "/api/events") {
        await route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: ": heartbeat\n\n",
        });
        return;
      }
      await route.fulfill({ json: data });
    });
    await page.goto("/");
    await page.getByLabel("管理员账号").fill("admin");
    await page.getByLabel("登录密码", { exact: true }).fill("fixture-password");
    await page.getByRole("button", { name: "进入控制台" }).click();
    await expect(
      page.getByRole("heading", { name: "工作空间总览" }),
    ).toBeVisible();
    await use(workspace);
  },
});

test("cancelling node deletion leaves the row and sends no delete request", async ({
  page,
  workspace,
}) => {
  await page.getByRole("link", { name: "代理节点", exact: true }).click();
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("删除节点「US A」");
    expect(dialog.message()).toContain("代理将切换到剩余节点");
    await dialog.dismiss();
  });
  await page
    .getByRole("button", { name: "删除节点 US A", exact: true })
    .click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  expect(workspace.deletes).toHaveLength(0);
});

test("deleting from node details closes the dialog and refreshes the list", async ({
  page,
  workspace,
}) => {
  await page.getByRole("link", { name: "代理节点", exact: true }).click();
  await page.getByRole("button", { name: "Japan B", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "删除节点", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.getByRole("alert")).toContainText("节点已删除");
  expect(workspace.deletes).toEqual([
    { path: "/api/nodes/fixture-b", body: null },
  ]);
});

test("batch deletion clears selection and shows the empty workspace", async ({
  page,
  workspace,
}) => {
  await page.getByRole("link", { name: "代理节点", exact: true }).click();
  await page.getByLabel("选择所有可见节点").check();
  await expect(page.getByText("已选择 2 个节点")).toBeVisible();
  await page.screenshot({
    path: "test-results/deletion-nodes.png",
    fullPage: true,
  });
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("删除选中的 2 个节点");
    expect(dialog.message()).toContain("代理将停止");
    await dialog.accept();
  });
  await page.getByRole("button", { name: "删除所选", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await expect(page.getByText("先导入一个订阅", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "删除所选", exact: true }),
  ).toHaveCount(0);
  expect(workspace.deletes).toEqual([
    { path: "/api/nodes", body: { ids: ["fixture-a", "fixture-b"] } },
  ]);
});

test("failed deletion keeps the node and selection and displays the error", async ({
  page,
  workspace,
}) => {
  await page.getByRole("link", { name: "代理节点", exact: true }).click();
  await page.getByLabel("选择 Japan B", { exact: true }).check();
  await page.route("**/api/nodes/fixture-b", (route) =>
    route.fulfill({
      status: 400,
      json: { error: "Deletion failed; existing nodes preserved" },
    }),
  );
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "删除节点 Japan B", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("Deletion failed");
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect(page.getByLabel("选择 Japan B", { exact: true })).toBeChecked();
  expect(workspace.deletes).toHaveLength(0);
});

test("last subscription can be deleted with a visible button on mobile", async ({
  page,
  workspace,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "订阅管理", exact: true }).click();
  await expect(page.locator(".sidebar")).not.toBeInViewport();
  const remove = page.getByRole("button", {
    name: "删除订阅 Example",
    exact: true,
  });
  await expect(remove).toBeVisible();
  await expect(remove).toBeInViewport();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.screenshot({
    path: "test-results/deletion-mobile-source.png",
    fullPage: true,
  });
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("代理将停止");
    await dialog.accept();
  });
  await remove.click();
  await expect(page.locator(".source-card")).toHaveCount(0);
  await expect(page.getByRole("alert")).toContainText("订阅已删除");
  expect(workspace.sources).toHaveLength(0);
  expect(workspace.nodes).toHaveLength(0);
});

test("finished task records can be deleted individually", async ({
  page,
  workspace,
}) => {
  await page.getByRole("link", { name: "测试任务", exact: true }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "删除任务 finished-task", exact: true })
    .click();
  await expect(page.locator(".task-card")).toHaveCount(1);
  await expect(page.getByRole("alert")).toContainText("任务记录已删除");
  expect(workspace.nodes[0].status).toBe("verified");
  expect(workspace.deletes).toEqual([
    { path: "/api/jobs/finished-task", body: null },
  ]);
});

test("clearing finished tasks preserves active tasks and disables their delete button", async ({
  page,
  workspace,
}) => {
  workspace.jobs.push({
    ...workspace.jobs[0],
    id: "running-task",
    status: "running",
    finished_at: null,
  });
  await page.goto("/jobs");
  await expect(page.locator(".task-card")).toHaveCount(3);
  await expect(
    page.getByRole("button", { name: "删除任务 running-task", exact: true }),
  ).toBeDisabled();
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "清空已结束任务", exact: true })
    .click();
  await expect(page.locator(".task-card")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "取消", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "清空已结束任务", exact: true }),
  ).toBeDisabled();
  expect(workspace.jobs.map((job) => job.id)).toEqual(["running-task"]);
  expect(workspace.nodes[0].status).toBe("verified");
  await page.getByRole("link", { name: "代理节点", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "删除节点 US A", exact: true }),
  ).toBeDisabled();
});
