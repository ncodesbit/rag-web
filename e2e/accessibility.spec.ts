import { expect, test } from "@playwright/test";
import { expectNoA11yViolations, mock, seededCollection } from "./helpers";

test.beforeEach(async ({ request }) => {
  await mock(request, "reset");
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme });

    test("main pages have no detectable WCAG A/AA violations", async ({ page, request }) => {
      await page.goto("/");
      await expect(page.getByText("No collections yet")).toBeVisible();
      await expectNoA11yViolations(page, `${colorScheme} empty collections page`);

      const collection = await seededCollection(request);

      await page.goto("/");
      await expect(page.getByRole("link", { name: collection.name })).toBeVisible();
      await expectNoA11yViolations(page, `${colorScheme} collections page`);

      await page.getByRole("button", { name: "New collection" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expectNoA11yViolations(page, `${colorScheme} create dialog`);
      await page.keyboard.press("Escape");

      await page.goto(`/collections/${collection.id}`);
      await expect(page.getByText("Ready").first()).toBeVisible();
      await expectNoA11yViolations(page, `${colorScheme} documents tab`);

      await page.goto(`/collections/${collection.id}?tab=ask`);
      await expect(page.getByLabel("Question")).toBeVisible();
      await expectNoA11yViolations(page, `${colorScheme} ask tab`);

      await page.goto(`/collections/${collection.id}?tab=search`);
      await expect(page.getByLabel("Search query")).toBeVisible();
      await expectNoA11yViolations(page, `${colorScheme} search tab`);
    });
  });
}
