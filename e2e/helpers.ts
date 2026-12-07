import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const MOCK_URL = "http://127.0.0.1:18080";

// Playwright loads specs as CommonJS in this project, so `__dirname` is available.
const fixturesDir = join(__dirname, "fixtures");

export const FIXTURES = {
  sse: join(fixturesDir, "server-sent-events.md"),
  caching: join(fixturesDir, "http-caching.md"),
  hybrid: join(fixturesDir, "hybrid-retrieval.md"),
};

export function fixtureFile(path: string) {
  return { name: basename(path), mimeType: "text/markdown", buffer: readFileSync(path) };
}

/** Picks files with the upload control once it is interactive (enabled after hydration). */
export async function chooseFiles(page: Page, files: Array<ReturnType<typeof fixtureFile>>) {
  await expect(page.getByRole("button", { name: "Choose files" })).toBeEnabled();
  await page.getByLabel("Upload documents").setInputFiles(files);
}

/** Test-only controls of the mock rag-service (not part of the API contract). */
export async function mock(request: APIRequestContext, path: string, body: unknown = {}) {
  const response = await request.post(`${MOCK_URL}/__mock/${path}`, { data: body });
  expect(response.ok()).toBe(true);
  return response.json();
}

export async function mockStats(request: APIRequestContext) {
  const response = await request.get(`${MOCK_URL}/__mock/stats`);
  return (await response.json()) as {
    asks_started: number;
    asks_completed: number;
    asks_aborted: number;
  };
}

/** Creates a collection through the BFF, like the UI does. */
export async function createCollection(
  request: APIRequestContext,
  name: string,
  description?: string,
) {
  const response = await request.post("/api/collections", { data: { name, description } });
  expect(response.status()).toBe(201);
  return (await response.json()) as { id: string; name: string };
}

export async function uploadFixtures(
  request: APIRequestContext,
  collectionId: string,
  files: string[],
) {
  for (const file of files) {
    const response = await request.post(`/api/collections/${collectionId}/documents`, {
      multipart: { file: fixtureFile(file) },
    });
    expect(response.status()).toBe(202);
  }
}

export async function waitUntilReady(request: APIRequestContext, collectionId: string) {
  await expect
    .poll(
      async () => {
        const response = await request.get(`/api/collections/${collectionId}/documents`);
        const body = (await response.json()) as { items: Array<{ status: string }> };
        return body.items.length > 0 && body.items.every((item) => item.status === "ready");
      },
      { timeout: 15_000, intervals: [250] },
    )
    .toBe(true);
}

/** A collection with every fixture ingested. */
export async function seededCollection(request: APIRequestContext, name = "Web platform notes") {
  const collection = await createCollection(
    request,
    name,
    "Short notes on server-sent events, HTTP caching and hybrid retrieval.",
  );
  await uploadFixtures(request, collection.id, [FIXTURES.sse, FIXTURES.caching, FIXTURES.hybrid]);
  await waitUntilReady(request, collection.id);
  return collection;
}

/** Lets finite CSS animations and transitions settle so axe measures final colours. */
async function settleAnimations(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
}

export async function expectNoA11yViolations(page: Page, context: string) {
  await settleAnimations(page);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const violations = results.violations.map((violation) => ({
    rule: violation.id,
    impact: violation.impact,
    targets: violation.nodes.map((node) => node.target.join(" ")),
  }));
  expect(violations, `accessibility violations on ${context}`).toEqual([]);
}
