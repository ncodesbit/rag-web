import { expect, test } from "@playwright/test";
import {
  FIXTURES,
  chooseFiles,
  expectNoA11yViolations,
  fixtureFile,
  mock,
  seededCollection,
} from "./helpers";

test.beforeEach(async ({ request }) => {
  await mock(request, "reset");
});

test("create a collection, ingest documents, ask with citations, compare retrieval modes", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Collections", level: 1 })).toBeVisible();
  await expect(page.getByText("No collections yet")).toBeVisible();

  // Create
  await page.getByRole("button", { name: "New collection" }).click();
  const dialog = page.getByRole("dialog", { name: "New collection" });
  await dialog.getByRole("button", { name: "Create collection" }).click();
  await expect(dialog.getByText("Name is required")).toBeVisible();
  await dialog.getByLabel("Name").fill("E2E notes");
  await dialog.getByLabel(/Description/).fill("Created by the end-to-end suite.");
  await dialog.getByRole("button", { name: "Create collection" }).click();

  await expect(page).toHaveURL(/\/collections\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "E2E notes", level: 1 })).toBeVisible();
  await expect(page.getByText("No documents yet")).toBeVisible();

  // Upload three files and watch them ingest
  await chooseFiles(page, [
    fixtureFile(FIXTURES.sse),
    fixtureFile(FIXTURES.caching),
    fixtureFile(FIXTURES.hybrid),
  ]);

  const uploads = page.getByRole("region", { name: "Uploads" });
  await expect(uploads.getByRole("listitem")).toHaveCount(3);

  const table = page.getByRole("table", { name: "Documents in this collection" });
  await expect(table.getByRole("row")).toHaveCount(4); // header + 3
  await expect(table.getByText(/Pending|Processing/).first()).toBeVisible();
  await expect(table.getByText("Ready")).toHaveCount(3, { timeout: 15_000 });
  await expect(uploads.getByText("Ingested")).toHaveCount(3);
  await expect(page.getByRole("tab", { name: /Documents/ })).toContainText("3");

  // Polling stops once nothing is pending or processing.
  let documentListRequests = 0;
  page.on("request", (request) => {
    if (/\/api\/collections\/[^/]+\/documents$/.test(request.url()) && request.method() === "GET") {
      documentListRequests += 1;
    }
  });
  await page.waitForTimeout(4_000);
  expect(documentListRequests).toBe(0);

  await expectNoA11yViolations(page, "documents tab");

  // Ask
  await page.getByRole("tab", { name: "Ask" }).click();
  await expect(page).toHaveURL(/\?tab=ask$/);
  const question = page.getByLabel("Question");
  await question.fill("Why do servers send ping comments on an event stream?");
  await question.press("Enter");

  const answer = page.getByTestId("answer");
  // Progressive rendering: the Stop button is shown while text is still arriving.
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  await expect(answer).not.toBeEmpty();
  await expect(page.getByTestId("answer-meta")).toContainText("mock-model", { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Stop" })).toBeHidden();

  // Markers sit right after the sentence they support.
  await expect(answer).toContainText(/\.\[1\]/);
  const firstCitation = page.getByRole("button", { name: /^Citation 1:/ }).first();
  await expect(firstCitation).toHaveAttribute("aria-pressed", "false");

  await firstCitation.click();
  await expect(firstCitation).toHaveAttribute("aria-pressed", "true");
  const source = page.locator("#source-1");
  await expect(source).toHaveAttribute("aria-current", "true");
  await expect(source.locator("mark")).toContainText("ping");

  await expectNoA11yViolations(page, "ask tab with an answer");

  // Search playground
  await page.getByRole("tab", { name: "Search" }).click();
  await expect(page).toHaveURL(/\?tab=search$/);
  await page.getByLabel("Search query").fill("how does reciprocal rank fusion combine rankings");
  await page.getByRole("button", { name: "Search", exact: true }).click();

  for (const mode of ["Keyword", "Vector", "Hybrid"]) {
    const column = page.getByRole("region", { name: mode });
    await expect(column.getByRole("listitem").first()).toBeVisible();
  }
  const hybrid = page.getByRole("region", { name: "Hybrid" });
  await expect(hybrid.getByRole("list", { name: "Rank in other modes" }).first()).toContainText(
    "V #",
  );
  await expect(page.getByText(/hybrid shares \d+ of \d+ results/)).toBeVisible();

  await page.getByLabel("Top k").selectOption("3");
  for (const mode of ["Keyword", "Vector", "Hybrid"]) {
    const hits = page.getByRole("region", { name: mode }).locator("ol > li");
    await expect.poll(() => hits.count()).toBeLessThanOrEqual(3);
  }

  await expectNoA11yViolations(page, "search tab with results");

  // The tab survives a reload because it lives in the URL.
  await page.reload();
  await expect(page.getByRole("tab", { name: "Search" })).toHaveAttribute("aria-selected", "true");
});

test("uploading the same file twice reports the duplicate and points to the existing row", async ({
  page,
  request,
}) => {
  const response = await request.post("/api/collections", { data: { name: "Duplicates" } });
  const collection = (await response.json()) as { id: string };
  await page.goto(`/collections/${collection.id}`);

  await chooseFiles(page, [fixtureFile(FIXTURES.caching)]);
  const table = page.getByRole("table", { name: "Documents in this collection" });
  await expect(table.getByRole("row")).toHaveCount(2);

  await chooseFiles(page, [fixtureFile(FIXTURES.caching)]);
  const uploads = page.getByRole("region", { name: "Uploads" });
  await expect(uploads.getByText("This file is already in the collection.")).toBeVisible();
  await uploads.getByRole("button", { name: "Show existing" }).click();
  await expect(table.locator("tbody tr.animate-flash")).toHaveCount(1);
  await expect(table.getByRole("row")).toHaveCount(2);
});

test("files that fail the client-side checks are never sent", async ({ page, request }) => {
  const response = await request.post("/api/collections", { data: { name: "Validation" } });
  const collection = (await response.json()) as { id: string };
  await page.goto(`/collections/${collection.id}`);

  let uploadRequests = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/documents")) uploadRequests += 1;
  });

  await chooseFiles(page, [
    { name: "data.json", mimeType: "application/json", buffer: Buffer.from("{}") },
  ]);
  await expect(page.getByText(/Unsupported file type/)).toBeVisible();
  expect(uploadRequests).toBe(0);
});

test("stopping an answer aborts the upstream stream", async ({ page, request }) => {
  const collection = await seededCollection(request);
  await mock(request, "config", { stream_delay_ms: 250 });

  await page.goto(`/collections/${collection.id}?tab=ask`);
  const question = page.getByLabel("Question");
  await question.fill("What does no-cache mean?");
  await page.getByRole("button", { name: "Ask" }).click();

  const answer = page.getByTestId("answer");
  await expect(answer).not.toBeEmpty();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText(/Stopped\. Showing the partial answer/)).toBeVisible();

  await expect
    .poll(
      async () =>
        (await (await request.get("http://127.0.0.1:18080/__mock/stats")).json()).asks_aborted,
      {
        timeout: 5_000,
      },
    )
    .toBeGreaterThanOrEqual(1);
});

test("extractive mode and mid-stream errors are explained", async ({ page, request }) => {
  const collection = await seededCollection(request);
  await page.goto(`/collections/${collection.id}?tab=ask`);
  const question = page.getByLabel("Question");

  await mock(request, "config", { provider: "extractive" });
  await question.fill("What does no-store forbid?");
  await question.press("Enter");
  await expect(page.getByText("Extractive mode")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("answer-meta")).toHaveText("extractive");

  await mock(request, "config", { provider: "anthropic" });
  await question.fill("What does no-store forbid? [error]");
  await question.press("Enter");
  await expect(
    page.getByRole("alert").filter({ hasText: "Language model unavailable" }),
  ).toBeVisible();
  await expect(page.getByTestId("answer")).not.toBeEmpty(); // the partial answer is kept
});

test("an unreachable backend shows an actionable error and recovers on retry", async ({
  page,
  request,
}) => {
  await mock(request, "fault", { mode: "drop" });
  await page.goto("/");

  const alert = page.getByRole("alert").filter({ hasText: "rag-service is unreachable" });
  await expect(alert).toBeVisible({ timeout: 15_000 });
  await expect(alert).toContainText(/Request ID: [0-9a-f-]{36}/);
  await expect(page.getByRole("button", { name: "rag-service unreachable" })).toBeVisible();

  await mock(request, "fault", { mode: "none" });
  await alert.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("No collections yet")).toBeVisible();
});

test("unknown collections render the not-found page", async ({ page }) => {
  await page.goto("/collections/00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();

  await page.goto("/collections/not-a-uuid");
  await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
});
