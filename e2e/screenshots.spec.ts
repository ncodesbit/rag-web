import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { mock, seededCollection } from "./helpers";

/**
 * Captures the README screenshots against the mock rag-service.
 * Runs only with `pnpm screenshots` (CAPTURE_SCREENSHOTS=1); excluded from `pnpm e2e`.
 */
const outputDir = join(__dirname, "..", "docs", "screenshots");

test.beforeAll(() => {
  mkdirSync(outputDir, { recursive: true });
});

test.beforeEach(async ({ request }) => {
  await mock(request, "reset");
});

test("ask tab with a cited answer", async ({ page, request }) => {
  const collection = await seededCollection(request);
  await page.goto(`/collections/${collection.id}?tab=ask`);

  const question = page.getByLabel("Question");
  // The submit button enables once the page is hydrated and the question is valid.
  await expect(async () => {
    await question.fill("Why do servers send ping comments on an event stream?");
    await expect(page.getByRole("button", { name: "Ask", exact: true })).toBeEnabled({
      timeout: 1_000,
    });
  }).toPass();
  await question.press("Enter");
  await expect(page.getByTestId("answer-meta")).toContainText("mock-model", { timeout: 15_000 });

  await page
    .getByRole("button", { name: /^Citation 1:/ })
    .first()
    .click();
  await expect(page.locator("#source-1 mark")).toBeVisible();
  await page.mouse.move(0, 0);
  await page.evaluate(() => window.scrollTo(0, 0));

  await page.screenshot({ path: join(outputDir, "ask.png"), animations: "disabled" });
});

test("search tab comparing retrieval modes", async ({ page, request }) => {
  const collection = await seededCollection(request);
  await page.goto(`/collections/${collection.id}?tab=search`);

  const searchButton = page.getByRole("button", { name: "Search", exact: true });
  await expect(async () => {
    await page.getByLabel("Search query").fill("how does reciprocal rank fusion combine rankings");
    await expect(searchButton).toBeEnabled({ timeout: 1_000 });
  }).toPass();
  await searchButton.click();
  for (const mode of ["Keyword", "Vector", "Hybrid"]) {
    await expect(
      page.getByRole("region", { name: mode }).getByRole("listitem").first(),
    ).toBeVisible();
  }
  await page.mouse.move(0, 0);

  await page.screenshot({ path: join(outputDir, "search.png"), animations: "disabled" });
});
