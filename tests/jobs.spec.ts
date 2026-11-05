import { expect, test } from "../fixtures";

// 23 seeded jobs: 5 Swiggy, 8 SDET titles, 5 of each status (3 of the last two), scores 40-84, 11 from Naukri
test.describe("Jobs page", () => {
  test.beforeEach(async ({ page, account }) => {
    await page.request.post("/api/__test__/seed", { data: { email: account, count: 23 } });
  });

  test("TC-LIST-01 pages through results without overlap @smoke", async ({ jobs, page }) => {
    await jobs.goto("?size=10");
    await expect(jobs.showing).toHaveText("Showing 1–10 of 23");
    const first = await jobs.rows.locator(".row-title").allTextContents();
    expect(first).toHaveLength(10);

    await jobs.pageButton(3).click();
    await expect(jobs.showing).toHaveText("Showing 21–23 of 23");
    await expect(jobs.rows).toHaveCount(3);
    await expect(page).toHaveURL(/page=3/);
    await expect(page.getByRole("button", { name: "Next page" })).toBeDisabled();

    await page.getByRole("button", { name: "Previous page" }).click();
    await expect(jobs.showing).toHaveText("Showing 11–20 of 23");
  });

  test("TC-LIST-02 changing page size returns to page 1", async ({ jobs, page }) => {
    await jobs.goto("?size=10&page=2");
    await page.getByLabel("Jobs per page").selectOption("50");
    await expect(jobs.showing).toHaveText("Showing 1–23 of 23");
    await expect(page).not.toHaveURL(/page=/);
  });

  test("TC-LIST-03 a page past the end shows the last page", async ({ jobs }) => {
    await jobs.goto("?size=10&page=99");
    await expect(jobs.showing).toHaveText("Showing 21–23 of 23");
  });

  test("TC-LIST-04 search finds company and title, ignoring case", async ({ jobs, page }) => {
    await jobs.goto();
    await jobs.search.fill("swiggy");
    await expect(jobs.showing).toHaveText("Showing 1–5 of 5");
    await expect(page).toHaveURL(/q=swiggy/);
    await jobs.search.fill("SDET");
    await expect(jobs.showing).toHaveText("Showing 1–8 of 8");
  });

  test("TC-LIST-05 no match shows an empty state that clears", async ({ jobs, page }) => {
    await jobs.goto();
    await jobs.search.fill("zzz-no-such-job");
    await expect(page.getByText("No jobs match these filters")).toBeVisible();
    await page.getByRole("button", { name: "Clear all filters" }).click();
    await expect(jobs.showing).toHaveText("Showing 1–20 of 23");
    await expect(jobs.search).toHaveValue("");
  });

  test("TC-LIST-06 tabs filter and show live counts", async ({ jobs }) => {
    await jobs.goto();
    await expect(jobs.tab("All").locator(".count")).toHaveText("23");
    await jobs.tab("In progress").click();
    await expect(jobs.showing).toHaveText("Showing 1–10 of 10");
    await jobs.search.fill("swiggy");
    await expect(jobs.tab("All").locator(".count")).toHaveText("5");
  });

  test("TC-LIST-07 status, score and source filters work", async ({ jobs }) => {
    await jobs.goto();
    await jobs.filterBy("Status", "interview");
    await expect(jobs.showing).toHaveText("Showing 1–5 of 5");
    await jobs.filterBy("Status", "");
    await jobs.filterBy("Match score", "high");
    await expect(jobs.showing).toHaveText("Showing 1–3 of 3");
    expect(Math.min(...(await jobs.scores()))).toBeGreaterThanOrEqual(80);
    await jobs.filterBy("Match score", "");
    await jobs.filterBy("Source", "naukri");
    await expect(jobs.showing).toHaveText("Showing 1–11 of 11");
  });

  test("TC-LIST-08 sorting by score orders high to low", async ({ jobs, page }) => {
    await jobs.goto("?size=50");
    await jobs.filterBy("Sort by", "score");
    await expect(page).toHaveURL(/sort=score/);
    await expect.poll(async () => (await jobs.scores())[0]).toBe(84);
    const scores = await jobs.scores();
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  test("TC-LIST-09 filters survive reload and the back button", async ({ jobs, page }) => {
    await jobs.goto();
    await jobs.filterBy("Match score", "high");
    await expect(jobs.showing).toHaveText("Showing 1–3 of 3");
    await page.reload();
    await expect(page.getByLabel("Match score")).toHaveValue("high");
    await expect(jobs.showing).toHaveText("Showing 1–3 of 3");

    await jobs.rows.first().click();
    await expect(page).toHaveURL(/\/applications\//);
    await page.goBack();
    await expect(page).toHaveURL(/score=high/);
    await expect(jobs.showing).toHaveText("Showing 1–3 of 3");
  });

  test("TC-LIST-10 clear filters resets everything", async ({ jobs, page }) => {
    await jobs.goto("?q=swiggy&score=mid&source=naukri");
    await jobs.clearFilters.click();
    await expect(page).not.toHaveURL(/\?/);
    await expect(jobs.showing).toHaveText("Showing 1–20 of 23");
  });

  test("TC-LIST-11 the dashboard shows six recent jobs and links to all", async ({ dashboard, page }) => {
    await dashboard.goto();
    await expect(dashboard.rows).toHaveCount(6);
    await page.getByRole("link", { name: "View all 23 jobs" }).click();
    await expect(page).toHaveURL(/\/jobs$/);
  });
});
