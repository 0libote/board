import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Workspace } from "../src/generated";

test("owner edits persist, stale writes roll back, and logout revokes access", async ({
  page,
}) => {
  test.setTimeout(60000);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const credentials = async () => {
    await page.getByLabel("Username").fill("reader");
    await page.locator('input[name="password"]').fill("temporary-password");
  };
  const title = page.getByRole("textbox", { name: "Title", exact: true });
  const card = page.locator("button.card");
  const api = page.request;

  await test.step("set up the owner and create a card", async () => {
    expect((await api.get("/api/workspace")).status()).toBe(401);
    await page.goto("/");
    await credentials();
    await page.locator('input[name="confirm"]').fill("temporary-password");
    await button("Create account").click();
    await button("Open my board").click();
    await button("New card").click();
    await title.fill("Read a book");
    await page.getByRole("textbox", { name: "Notes" }).fill("## Chapter one");
    await button("View").click();
    await expect(
      page.getByRole("heading", { name: "Chapter one" }),
    ).toBeVisible();
    const created = page.waitForResponse(
      (r) => r.url().endsWith("/api/tasks") && r.request().method() === "POST",
    );
    await button("Create card").click();
    expect((await created).status()).toBe(204);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(card).toContainText("Read a book");
  });

  await test.step("the card editor is centered on desktop and full screen on mobile", async () => {
    await card.click();
    const dialog = page.getByRole("dialog");
    await expect(button("View")).toHaveAttribute("aria-pressed", "true");
    await expect(
      dialog.getByRole("heading", { name: "Chapter one" }),
    ).toBeVisible();
    await button("Edit").click();
    const desktop = page.viewportSize()!;
    for (const size of [desktop, { width: 375, height: 667 }]) {
      await page.setViewportSize(size);
      await expect(dialog).toBeVisible();
      const box = (await dialog.boundingBox())!;
      expect(
        await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      const notes = (await dialog.getByLabel("Notes").boundingBox())!;
      const status = (await dialog.getByLabel("Status").boundingBox())!;
      if (size === desktop) {
        expect(box.x).toBeGreaterThan(0);
        expect(box.y).toBeGreaterThan(0);
        expect(Math.abs(box.x * 2 + box.width - size.width)).toBeLessThan(1);
        expect(Math.abs(box.y * 2 + box.height - size.height)).toBeLessThan(1);
        expect(status.x).toBeGreaterThan(notes.x + notes.width);
      } else {
        expect(box).toEqual({ x: 0, y: 0, ...size });
        await expect(dialog).toHaveCSS("border-radius", "0px");
        expect(status.y).toBeGreaterThan(notes.y + notes.height);
      }
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await page.setViewportSize(desktop);
  });

  await test.step("save only the edited task and inspect history after reload", async () => {
    await card.click();
    const saved = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/tasks/1") && r.request().method() === "PATCH",
    );
    const viewer = await page.context().newPage();
    await viewer.goto("/");
    const remoteCard = viewer.locator("button.card");
    await remoteCard.click();
    const remoteTitle = viewer.getByRole("textbox", {
      name: "Title",
      exact: true,
    });
    await expect(remoteTitle).toHaveValue("Read a book");
    await title.fill("Read two books");
    const response = await saved;
    expect(response.status()).toBe(204);
    const body = response.request().postDataJSON();
    expect(Object.keys(body).sort()).toEqual(["item", "revision"]);
    expect(body.item.title).toBe("Read two books");
    await expect(remoteTitle).toHaveValue("Read two books", { timeout: 10000 });
    await expect(remoteCard).toContainText("Read two books");
    await viewer.close();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await page.reload();
    await expect(card).toContainText("Read two books");
    await card.click();
    await button("History").click();
    await expect(page.getByText("Read a book → Read two books")).toBeVisible();
    const history = page.locator(".history");
    await expect(history.locator("section").first()).toContainText("Title");
    await page.getByLabel("History order").selectOption("oldest");
    await expect(history.locator("section").first()).toContainText("Created");
    await page.getByLabel("Filter history by field").selectOption("title");
    await expect(history.locator("section")).toHaveCount(1);
    await expect(button("Restore title")).toBeVisible();
    await button("Close").click();
  });

  await test.step("compare and restore an autosaved note", async () => {
    await card.click();
    await button("Edit").click();
    const saved = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/tasks/1") && r.request().method() === "PATCH",
    );
    await page.getByRole("textbox", { name: "Notes" }).fill("## Chapter two");
    expect((await saved).status()).toBe(204);
    await button("History").click();
    await page.getByLabel("Filter history by field").selectOption("notes");
    await page.locator(".history summary").click();
    await expect(page.locator(".history p")).toHaveText([
      "## Chapter one",
      "## Chapter two",
    ]);
    await button("Restore notes").click();
    await expect(
      page.getByRole("heading", { name: "Chapter one" }),
    ).toBeVisible();
    await button("Close").click();
  });

  await test.step("a competing revision wins over an optimistic completion", async () => {
    const { revision, projects }: Workspace = await (
      await api.get("/api/workspace")
    ).json();
    const item = { ...projects[0].items[0], title: "Changed elsewhere" };
    const pending = Promise.withResolvers<void>();
    await page.route(
      "**/api/tasks/1",
      async (route) => {
        await pending.promise;
        await route.continue();
      },
      { times: 1 },
    );
    try {
      await card.press("Control+Enter");
      await expect(card).toHaveAttribute("data-complete", "true");
      const other = await api.patch("/api/tasks/1", {
        data: { revision, item },
      });
      expect(other.status()).toBe(204);
    } finally {
      pending.resolve();
    }
    await expect(page.getByRole("alert")).toContainText(
      "Another device updated the board",
    );
    await expect(card).toHaveAttribute("data-complete", "false");
    await button("Reload").click();
    await expect(card).toContainText("Changed elsewhere");
    await expect(card).toHaveAttribute("data-complete", "false");
  });

  await test.step("revoke the session and sign back in", async () => {
    const cookie = (await page.context().cookies()).find(
      (c) => c.name === "board_session",
    );
    expect(cookie?.httpOnly).toBe(true);
    await button("Sign out").click();
    await expect(button("Sign in")).toBeVisible();
    expect(
      (
        await api.get("/api/workspace", {
          headers: { Cookie: "board_session=" + cookie?.value },
        })
      ).status(),
    ).toBe(401);
    await credentials();
    await button("Sign in").click();
    await expect(card).toContainText("Changed elsewhere");
  });

  await test.step("edit dates and cancel a discard without leaving the card", async () => {
    await card.click();
    const due = page.getByLabel("Due date", { exact: true });
    await button("Today").click();
    await expect(due).not.toHaveValue("");
    await button("Clear").click();
    await expect(due).toHaveValue("");
    await title.fill("");
    await button("Close").click();
    const prompt = page.getByRole("alertdialog");
    await prompt.getByRole("button", { name: "Cancel" }).click();
    await expect(title).toHaveValue("");
    await button("Close").click();
    await button("Discard changes").click();
    await expect(card).toContainText("Changed elsewhere");
  });

  await test.step("scope and revoke an MCP key", async () => {
    await button("Board settings").click();
    const settings = page.locator(".settings-modal");
    const desktop = page.viewportSize()!;
    for (const size of [{ width: 375, height: 667 }, desktop]) {
      await page.setViewportSize(size);
      await expect(settings).toBeVisible();
      expect(await settings.boundingBox()).toEqual({ x: 0, y: 0, ...size });
      await expect(button("Save changes")).toBeInViewport();
    }
    await button("MCP").click();
    await expect(page.getByLabel("Connection name")).toHaveValue(
      "My assistant",
    );
    await page.getByLabel("Network").selectOption("lan");
    await expect(page.getByRole("textbox", { name: "Server URL" })).toHaveValue(
      "http://127.0.0.1:31892/mcp",
    );
    await button("ChatGPT (OAuth)").click();
    await expect(page.getByRole("textbox", { name: "Server URL" })).toHaveValue(
      "https://board.test/mcp",
    );
    await button("API key").click();
    await page.getByLabel("Read all cards").uncheck();
    await expect(button("Create API key")).toBeDisabled();
    await page.getByLabel("Read all cards").check();
    await page.getByLabel("Connection name").fill("Reader");
    await button("Create API key").click();
    const key = await page
      .getByRole("textbox", { name: /Copy your key now/ })
      .inputValue();
    const data = { jsonrpc: "2.0", id: 1, method: "tools/list" };
    const headers = { Authorization: "Bearer " + key };
    const challenge = await api.post("/mcp", { data });
    expect(challenge.status()).toBe(401);
    expect(challenge.headers()["www-authenticate"]).toContain(
      "https://board.test/.well-known/oauth-protected-resource/mcp",
    );
    const list = await (await api.post("/mcp", { data, headers })).json();
    expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual([
      "list_cards",
      "get_card",
    ]);
    const denied = await api.post("/mcp", {
      headers,
      data: {
        ...data,
        method: "tools/call",
        params: { name: "delete_card", arguments: { id: 1, revision: 0 } },
      },
    });
    expect((await denied.json()).error.code).toBe(-32602);
    page.once("dialog", (d) => d.accept());
    await button("Revoke").click();
    await expect(page.getByText("No connections yet.")).toBeVisible();
    expect((await api.post("/mcp", { data, headers })).status()).toBe(401);
    await button("Cancel").click();
  });

  await test.step("bind ChatGPT consent to PKCE, rotate tokens and revoke the grant", async () => {
    const redirect_uri =
      "https://chatgpt.com/connector_platform_oauth_redirect";
    const register = (uri: string) =>
      api.post("/oauth/register", { data: { redirect_uris: [uri] } });
    expect((await register(redirect_uri + ".invalid")).status()).toBe(400);
    const { client_id } = await (await register(redirect_uri)).json();
    const code_verifier = "a".repeat(64);
    const origin = "https://board.test";
    const resource = origin + "/mcp";
    const query = new URLSearchParams({
      client_id,
      redirect_uri,
      resource,
      response_type: "code",
      state: "one & two",
      code_challenge_method: "S256",
      code_challenge: createHash("sha256")
        .update(code_verifier)
        .digest("base64url"),
    });
    await page.goto("/oauth/authorize?" + query);
    await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(1);
    for (const label of [
      "Create cards",
      "Edit and archive",
      "Delete permanently",
    ]) {
      await page.getByLabel(label).check();
    }
    // The local test server stands in for the HTTPS proxy and ChatGPT callback.
    const request = page.waitForRequest(/\/api\/mcp\/approve\?/);
    await page.route(/\/api\/mcp\/approve\?/, (route) =>
      route.fulfill({ json: { redirect: "/" } }),
    );
    await button("Allow access").click();
    const consent = await request;
    const approval = await api.post(consent.url(), {
      headers: { Origin: origin },
      data: consent.postDataJSON(),
    });
    expect(approval.status()).toBe(200);
    const callback = new URL((await approval.json()).redirect);
    expect(callback.origin + callback.pathname).toBe(redirect_uri);
    expect(callback.searchParams.get("state")).toBe("one & two");
    expect(callback.searchParams.get("iss")).toBe(origin);
    const form = {
      client_id,
      resource,
      redirect_uri,
      grant_type: "authorization_code",
      code: callback.searchParams.get("code")!,
      code_verifier,
    };
    const exchange = (values: Record<string, string>) =>
      api.post("/oauth/token", { form: values });
    expect(
      (await exchange({ ...form, code_verifier: "b".repeat(64) })).status(),
    ).toBe(400);
    const token = await (await exchange(form)).json();
    expect((await exchange(form)).status()).toBe(400);
    const refresh = {
      client_id,
      grant_type: "refresh_token",
      refresh_token: token.refresh_token,
    };
    const rotated = await (await exchange(refresh)).json();
    expect((await exchange(refresh)).status()).toBe(400);
    const call = async (name: string, args = {}) => {
      const res = await api.post("/mcp", {
        headers: { Authorization: "Bearer " + rotated.access_token },
        data: {
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name, arguments: args },
        },
      });
      return JSON.parse((await res.json()).result.content[0].text);
    };
    const { revision } = await call("list_cards");
    const created = await call("create_card", {
      title: "Temporary",
      revision,
      tags: ["Bug"],
    });
    expect(created.id).toBeTruthy();
    const id = created.id;
    expect((await call("list_cards", { query: "bug" })).cards).toContainEqual(
      expect.objectContaining({ id, tags: ["Bug"] }),
    );
    expect(
      (await call("edit_card", { id, title: "Stale", revision })).error,
    ).toBeTruthy();
    const edited = await call("edit_card", {
      id,
      title: "Edited",
      tags: [],
      revision: created.revision,
    });
    expect((await call("get_card", { id })).card).toMatchObject({
      title: "Edited",
      tags: [],
    });
    expect(
      (await call("delete_card", { id, revision: edited.revision })).id,
    ).toBe(id);
    const { grants } = await (await api.get("/api/mcp")).json();
    await api.delete("/api/mcp/" + grants[0].id);
    expect(
      (
        await exchange({ ...refresh, refresh_token: rotated.refresh_token })
      ).status(),
    ).toBe(400);
    await page.goto("/");
  });
  await test.step("preview card fields and density without saving changes", async () => {
    await button("Board settings").click();
    await button("My view").click();
    const preview = page.getByRole("region", { name: "Card preview" });
    const toggle = (name: string) =>
      page.getByRole("checkbox", { name, exact: true });
    await toggle("Tags").uncheck();
    await toggle("ID").uncheck();
    await expect(preview.locator(".meta")).toBeHidden();
    await expect(preview.locator(".priority")).toHaveText("High");
    await expect(preview.locator(".date")).toBeVisible();
    await toggle("Due date").uncheck();
    await expect(preview.locator(".date")).toHaveCount(0);
    await button("Card fields").click();
    await toggle("Priority").uncheck();
    await expect(preview.locator(".priority")).toHaveCount(0);
    await expect(button("Add field")).toBeVisible();
    await expect(page.getByText("Custom fields", { exact: true })).toHaveCount(
      1,
    );
    const desktop = page.viewportSize()!;
    await page.setViewportSize({ width: 375, height: 667 });
    const section = page.getByLabel("Settings section");
    await section.selectOption("Manage tags");
    await button("Edit tag Task").click();
    await expect(page.getByLabel("Tag name", { exact: true })).toHaveValue(
      "Task",
    );
    await button("All tags").click();
    await section.selectOption("Card fields");
    await expect(toggle("Priority")).not.toBeChecked();
    const body = page.locator(".pref-body");
    expect(await body.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    await button("Start date").click();
    const field = page.getByRole("dialog", { name: "Customize field" });
    await expect(field.getByLabel("Field label")).toHaveValue("Start date");
    await expect(field.getByLabel("Field type")).toHaveValue("date");
    await field.getByRole("button", { name: "Cancel" }).click();
    await expect(button("Edit Start date")).toHaveCount(0);
    await page.setViewportSize(desktop);
    await button("Next preview").click();
    await expect(preview).toContainText("Changed elsewhere");
    await button("Appearance").click();
    await page
      .getByRole("combobox", { name: "Card density" })
      .selectOption("Comfortable");
    await expect(preview.locator("strong")).toHaveCSS("font-size", "14px");
    await button("Cancel").click();
    await expect(card.locator(".card-tag")).toHaveCount(0);
    await expect(card.locator("strong")).toHaveCSS("font-size", "13px");
  });

  await test.step("follow system colours and respect an explicit light theme", async () => {
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(button("New card")).toHaveCSS(
      "background-color",
      "rgb(243, 243, 243)",
    );
    await expect(card).toHaveCSS("background-color", "rgb(23, 23, 23)");
    await button("Board settings").click();
    await button("Appearance").click();
    const mode = page.getByRole("combobox", { name: "Appearance" });
    await mode.click();
    await page.keyboard.press("Escape");
    await expect(mode).toBeVisible();
    await mode.selectOption("Light");
    await expect(card).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await page.getByLabel("Glass cards").check();
    await expect(page.locator(".shell")).toHaveAttribute("data-glass", "true");
    await page.getByRole("slider").press("ArrowRight");
    await expect(page.getByText("66%")).toBeVisible();
    await button("Cancel").click();
    await expect(card).toHaveCSS("background-color", "rgb(23, 23, 23)");
    await page.emulateMedia({ colorScheme: "light" });
    await button("Filter").click();
    await expect(page.locator(".floating")).toHaveCSS(
      "background-color",
      "rgba(0, 0, 0, 0)",
    );
    await button("Close").click();
  });

  await test.step("keep custom colours across preset changes and reload", async () => {
    await button("Board settings").click();
    await button("Appearance").click();
    await expect(button("Mono")).toHaveAttribute("aria-pressed", "true");
    await button("Forest").click();
    await button("Custom").click();
    await expect(page.getByLabel("Sidebar", { exact: true })).toHaveValue(
      "#13584e",
    );
    const hex = page.getByLabel("Gradient start hex");
    await hex.fill("#12");
    await expect(hex).not.toHaveJSProperty("validationMessage", "");
    await hex.fill("123456");
    await expect(
      page.getByLabel("Gradient start", { exact: true }),
    ).toHaveValue("#123456");
    await page.getByLabel("Accent", { exact: true }).fill("#ffffee");
    await expect(button("Save changes")).toHaveCSS("color", "rgb(0, 0, 0)");
    await button("Ocean").click();
    await button("Save changes").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.reload();
    await button("Board settings").click();
    await button("Appearance").click();
    await expect(button("Ocean")).toHaveAttribute("aria-pressed", "true");
    await button("Custom").click();
    await expect(
      page.getByLabel("Gradient start", { exact: true }),
    ).toHaveValue("#123456");
    await expect(page.getByLabel("Accent", { exact: true })).toHaveValue(
      "#ffffee",
    );
    await button("Save changes").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".shell")).toHaveCSS("--a", "#123456");
    const state: Workspace = await (await api.get("/api/workspace")).json();
    const theme = state.projects[0].theme!;
    theme.custom![1] = "invalid";
    expect((await api.put("/api/workspace", { data: state })).status()).toBe(
      422,
    );
    await button("Board settings").click();
    await button("Appearance").click();
    await button("Reset appearance").click();
    await button("Cancel").click();
    await expect(page.locator(".shell")).toHaveCSS("--a", "#123456");
  });

  await test.step("combine, rename, recolor and clear tags", async () => {
    await button("Board settings").click();
    await button("Manage tags").click();
    await page
      .locator(".tag-manager")
      .getByRole("button", { name: "Add tag" })
      .click();
    const input = page.getByLabel("Tag name", { exact: true });
    await input.fill("Review");
    await button("Purple").click();
    await button("Save changes").click();
    await card.click();
    const tag = (name: string) =>
      page
        .getByRole("group", { name: "Tags" })
        .getByRole("button", { name, exact: true });
    await tag("Review").click();
    await tag("Task").click();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await button("Close").click();
    await page.reload();
    await expect(card.locator(".card-tag")).toHaveCount(2);
    await page.evaluate(() =>
      localStorage.setItem(
        "board.views",
        JSON.stringify({
          TASK: { filter: { type: "Task", labels: "Review" }, group: "Label" },
        }),
      ),
    );
    await page.reload();
    await expect(page.locator(".scopes")).toContainText("Review");
    await expect(page.locator(".scopes")).toContainText("Task");
    await expect(card).toHaveCount(2);
    await button("Clear all").click();
    await button("Board options").click();
    await page.getByLabel("Group by").selectOption("None");
    await button("Close").click();
    const sidebar = page.locator("aside");
    await sidebar
      .getByRole("button", { name: "Filter by Review", exact: true })
      .click();
    await expect(card).toHaveCount(1);
    await expect(page.locator(".scopes")).toContainText("Review");
    await button("Clear all").click();
    await button("Board options").click();
    await page.getByLabel("Group by").selectOption("Tag");
    await button("Close").click();
    await expect(card).toHaveCount(2);
    await button("Board options").click();
    await page.getByLabel("Group by").selectOption("None");
    await button("Close").click();
    await sidebar.getByRole("button", { name: "Tags", exact: true }).click();
    await button("Edit Review").click();
    await page.getByLabel("Name", { exact: true }).fill("Feedback");
    await button("Save").click();
    await sidebar
      .getByRole("button", { name: "Filter by Feedback", exact: true })
      .click();
    await expect(card).toContainText("Feedback");
    await button("Clear all").click();
    await button("Board settings").click();
    await button("Manage tags").click();
    await page.getByLabel("Search tags").fill("feed");
    await button("Edit tag Feedback").click();
    await expect(page.locator(".tag-usage")).toContainText([
      "Changed elsewhere",
      "Custom fields",
    ]);
    await page.getByLabel("Color for Feedback").fill("#ab1245");
    await page.getByLabel("Tag name", { exact: true }).fill("QA");
    await button("Save changes").click();
    await expect(card).toContainText("QA");
    await expect(card.locator(".card-tag").filter({ hasText: "QA" })).toHaveCSS(
      "--tag-color",
      "#ab1245",
    );
    await card.click();
    const create = page.getByLabel("Find or create tag");
    await create.fill("Launch");
    await create.press("Enter");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await page.reload();
    await expect(card).toContainText("Launch");
    await button("Board settings").click();
    await button("Manage tags").click();
    await button("Edit tag Launch").click();
    await button("Remove Launch").click();
    await button("Remove tag").click();
    await button("Save changes").click();
    await expect(card).not.toContainText("Launch");
    await card.click();
    await tag("QA").click();
    await tag("Task").click();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await button("Close").click();
    await page.reload();
    await expect(card.locator(".card-tag")).toHaveCount(0);
  });

  await test.step("customize a tag from the sidebar in one save", async () => {
    const sidebar = page.locator("aside");
    await sidebar.getByRole("button", { name: "Add tag", exact: true }).click();
    const dialog = page.locator('[data-panel="tags"]');
    await dialog.getByLabel("Name", { exact: true }).fill("QA");
    await expect(button("Create tag")).toBeDisabled();
    await dialog.getByLabel("Name", { exact: true }).fill("Handoff");
    await button("Short text").dragTo(dialog.locator('[data-zone="top"]'));
    await dialog.getByLabel("Field label").fill("Contact");
    await button("Edit Contact").dragTo(dialog.locator('[data-zone="below"]'));
    await expect(dialog.locator('[data-zone="below"]')).toContainText(
      "Contact",
    );
    await button("Checkbox").dragTo(dialog.locator('[data-zone="below"]'), {
      targetPosition: { x: 12, y: 8 },
    });
    const below = dialog.locator('[data-zone="below"] button');
    await expect(below).toHaveText(["Checkbox", "Contact"]);
    await button("Edit Checkbox").dragTo(button("Edit Contact"), {
      targetPosition: { x: 12, y: 28 },
    });
    await expect(below).toHaveText(["Contact", "Checkbox"]);
    await dialog.getByLabel("Add field with properties").selectOption("move");
    await expect(dialog.locator('[data-zone="side"]')).toContainText("Move at");
    await dialog.getByLabel("Move to").selectOption({ index: 2 });
    const desktop = page.viewportSize()!;
    await page.setViewportSize({ width: 375, height: 667 });
    await expect(dialog).toBeVisible();
    expect(await dialog.boundingBox()).toEqual({
      x: 0,
      y: 0,
      ...page.viewportSize(),
    });
    await button("Edit Contact").click();
    await expect(dialog.getByLabel("Field label")).toBeInViewport();
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await button("Create tag").click();
    await page.setViewportSize(desktop);
    await sidebar.getByRole("button", { name: "Handoff", exact: true }).click();
    await expect(dialog.locator('[data-zone="below"]')).toContainText(
      "Contact",
    );
    await expect(dialog.getByLabel("Field label").first()).toHaveValue(
      "Contact",
    );
    await dialog.getByLabel("Name", { exact: true }).fill("Cancelled");
    await button("Cancel").click();
    await card.click();
    const tag = page
      .getByRole("group", { name: "Tags" })
      .getByRole("button", { name: "Handoff", exact: true });
    await tag.click();
    await expect(page.locator(".item-content .custom-field")).toHaveText([
      "ContactHandoff",
      "CheckboxHandoff",
    ]);
    await page.getByLabel("Contact", { exact: true }).fill("Alex");
    await expect(page.getByLabel("Move at", { exact: true })).toBeVisible();
    await button("Close").click();
    await sidebar.getByRole("button", { name: "Handoff", exact: true }).click();
    await dialog.getByLabel("Field label").first().fill("Owner");
    await button("Save").click();
    await card.click();
    await expect(page.getByLabel("Owner", { exact: true })).toHaveValue("Alex");
    await tag.click();
    await button("Close").click();
  });

  await test.step("combine shared tag fields with a private card layout", async () => {
    await button("Board settings").click();
    await button("Card fields").click();
    const dialog = page.getByRole("dialog", { name: "Customize field" });
    const add = async (
      label: string,
      type: string,
      position: string,
      tag?: string,
    ) => {
      await button("Add field").click();
      await dialog.getByLabel("Field label").fill(label);
      await dialog.getByLabel("Field type").selectOption(type);
      await dialog.getByLabel("Placement").selectOption(position);
      if (tag) await dialog.getByLabel("Show on").selectOption({ label: tag });
      if (type === "move")
        await dialog.getByLabel("Move to").selectOption({ index: 2 });
      await dialog.getByRole("button", { name: "Add field" }).click();
    };
    await button("Manage tags").click();
    await button("Edit tag QA").click();
    await add("Test plan", "paragraph", "below");
    await expect(button("Test plan")).toBeVisible();
    await button("Card fields").click();
    await add("Review at", "move", "side", "QA");
    await button("Save changes").click();
    await card.click();
    const plan = page.getByLabel("Test plan", { exact: true });
    await expect(plan).toHaveCount(0);
    const qa = page
      .getByRole("group", { name: "Tags" })
      .getByRole("button", { name: "QA", exact: true });
    await qa.click();
    await plan.fill("Verify the fix");
    await page
      .getByLabel("Review at", { exact: true })
      .fill("2099-12-03T12:30");
    await qa.click();
    await expect(plan).toHaveCount(0);
    await expect(page.getByText(/Scheduled moves paused/)).toBeVisible();
    const search = page.getByLabel("Find or create tag");
    await search.fill("QA");
    await search.press("Enter");
    await expect(page.getByText(/Scheduled moves paused/)).toHaveCount(0);
    await search.fill("anything");
    await qa.click();
    await button("Clear tag search").click();
    await page.getByText("Fields for this card only").click();
    await add("Reference", "text", "top");
    await page.getByLabel("Reference", { exact: true }).fill("ABC");
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await page.reload();
    await card.click();
    await expect(page.getByLabel("Reference", { exact: true })).toHaveValue(
      "ABC",
    );
    await expect(plan).toHaveCount(0);
    await qa.click();
    await expect(plan).toHaveValue("Verify the fix");
    await expect(page.getByLabel("Review at", { exact: true })).toHaveValue(
      "2099-12-03T12:30",
    );
    const status = page.getByRole("dialog").getByLabel("Status");
    const original = await status.inputValue();
    const target = await status.locator("option").nth(1).innerText();
    await page
      .getByLabel("Review at", { exact: true })
      .fill("2020-01-01T09:00");
    await expect(page.getByLabel("Review at", { exact: true })).toHaveValue("");
    await expect(status).toHaveValue(target);
    await status.selectOption(original);
    await qa.click();
    await button("Close").click();
  });

  await test.step("save board settings and move and remove a card", async () => {
    await button("Board settings").click();
    await page.getByLabel("Board name").fill("Reading");
    await button("Save changes").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTitle("Reading")).toBeVisible();
    const moved = page.waitForResponse((r) =>
      r.url().includes("/api/tasks/1?before="),
    );
    await card.dragTo(page.locator("article").nth(1));
    expect((await moved).status()).toBe(204);
    await page.reload();
    await expect(page.locator("article").nth(1).locator(".card")).toHaveCount(
      1,
    );
    await card.click();
    await button("Delete item").click();
    const confirmation = page.getByRole("alertdialog");
    await expect(confirmation).toContainText("Changed elsewhere");
    await expect(
      confirmation.getByRole("button", { name: "Cancel" }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(confirmation).toHaveCount(0);
    await expect(button("Delete item")).toBeFocused();
    await button("Delete item").click();
    const removed = page.waitForResponse(
      (r) => r.request().method() === "DELETE",
    );
    await button("Delete permanently").click();
    expect((await removed).status()).toBe(204);
    await expect(card).toHaveCount(0);
    expect((await api.get("/api/tasks/1")).status()).toBe(404);
  });
  await test.step("quick add opens the editor only when enabled", async () => {
    const quickAdd = async (name: string) => {
      await page.locator("article .add").first().click();
      const input = page.getByLabel("Quick title");
      await input.fill(name);
      await input.press("Enter");
      await expect(input).toHaveCount(0);
    };
    await quickAdd("First entry");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await button("Board settings").click();
    await button("My view").click();
    await page.getByLabel("Open editor after quick add").check();
    await button("Save changes").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.reload();
    await quickAdd("Second entry");
    await expect(title).toHaveValue("Second entry");
    await expect(button("Edit")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
  });
  await test.step("scroll a virtualized column to its last card", async () => {
    const state: Workspace = await (await api.get("/api/workspace")).json();
    const board = state.projects[0];
    board.items = Array.from({ length: 300 }, (_, i) => ({
      id: i + 2,
      title: "Book " + i,
      notes: "",
      lane: board.lanes[0],
      tags: ["Task"],
      priority: "Medium",
      module: "",

      due: "",
      archived: false,
    }));
    board.next = 302;
    expect((await api.put("/api/workspace", { data: state })).status()).toBe(
      204,
    );
    await page.reload();
    await expect(card.first()).toContainText("Book 0");
    expect(await card.count()).toBeLessThan(80);
    const lane = page.locator("article").first();
    await lane.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(card.last()).toContainText("Book 299");
    await card.last().click();
    await expect(title).toHaveValue("Book 299");
  });
});
test("embedded assets negotiate compression and isolate private responses", async ({
  request,
}) => {
  const home = await request.get("/", { headers: { "Accept-Encoding": "br" } });
  expect(home.headers()["content-encoding"]).toBe("br");
  expect(home.headers()["cache-control"]).toBe("no-cache");
  const asset = (await home.text()).match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  expect(asset).toBeTruthy();
  const js = await request.get(asset!, {
    headers: { "Accept-Encoding": "br;q=0" },
  });
  expect(js.headers()["cache-control"]).toContain("immutable");
  expect(js.headers()["content-encoding"]).toBeUndefined();
  expect((await request.get("/api/session")).headers()["cache-control"]).toBe(
    "no-store",
  );
});

test("cross-site session discovery leaves private data and writes blocked", async ({
  request,
}) => {
  const headers = { "Sec-Fetch-Site": "cross-site" };
  const session = await request.get("/api/session", { headers });
  expect(session.status()).toBe(200);
  expect(session.headers()["cache-control"]).toBe("no-store");
  expect((await request.get("/api/workspace", { headers })).status()).toBe(403);
  expect(
    (await request.post("/api/logout", { headers, data: {} })).status(),
  ).toBe(403);
});

test("live socket upgrades need a session and the request's own origin", async ({
  request,
  baseURL,
}) => {
  const headers = {
    Connection: "Upgrade",
    Upgrade: "websocket",
    "Sec-WebSocket-Version": "13",
    "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
    Origin: new URL(baseURL!).origin,
  };
  expect((await request.get("/api/workspace/live", { headers })).status()).toBe(
    401,
  );
  expect(
    (
      await request.get("/api/workspace/live", {
        headers: { ...headers, Origin: "https://attacker.example" },
      })
    ).status(),
  ).toBe(403);
});
