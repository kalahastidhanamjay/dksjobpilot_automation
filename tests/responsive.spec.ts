import { addJob, expect, jobPost, test } from "../fixtures";

// Runs in the "phone" project (Pixel 7 viewport and touch)
test.describe("Phone layout", () => {
  test("TC-UI-01 login page fits the screen", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  test("TC-UI-02 sidebar becomes a five-item bottom bar @smoke", async ({ page, account }) => {
    void account;
    await page.goto("/dashboard");
    await expect(page.locator(".sidebar")).toBeHidden();
    await expect(page.locator(".tabbar a")).toHaveCount(5);
    await page.locator(".tabbar a", { hasText: "Jobs" }).click();
    await expect(page).toHaveURL(/\/jobs/);
  });

  for (const path of ["/dashboard", "/jobs", "/interview-prep", "/profile", "/connections"]) {
    test(`TC-UI-03 ${path} has no sideways scrolling`, async ({ page, account }) => {
      void account;
      await page.goto(path);
      await expect(page.locator(".page-head h1")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });
  }

  test("TC-UI-04 job rows show the status once", async ({ page, account }) => {
    void account;
    await addJob(page, jobPost());
    await page.goto("/jobs");
    const row = page.locator(".row-item").first();
    await expect(row.locator(".pill:visible")).toHaveCount(1);
  });

  test("TC-UI-05 the job page works on a phone", async ({ page, account }) => {
    void account;
    const id = await addJob(page, jobPost());
    await page.goto(`/applications/${id}`);
    await expect(page.getByRole("button", { name: "Send application" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
});
