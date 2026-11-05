import { expect, signUp, test, uniqueEmail } from "../fixtures";

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

test.describe("Resume upload and profile", () => {
  test.beforeEach(async ({ page }) => {
    await signUp(page.request, uniqueEmail());
  });

  test("TC-PROF-01 a new user is asked for a resume first", async ({ page }) => {
    await page.goto("/profile");
    await expect(page.getByText("Step 1 · Upload your resume")).toBeVisible();
    await expect(page.getByText("About you")).toHaveCount(0);
  });

  test("TC-PROF-02 a PDF resume fills the preview, which saves @smoke", async ({ page, profile }) => {
    const pdf = await (await page.request.get("/api/__test__/resume.pdf")).body();
    await page.goto("/profile");
    await profile.upload("cv.pdf", "application/pdf", pdf);

    await expect(profile.heading("Check your details")).toBeVisible();
    await expect(page.locator("#f-phone")).toHaveValue("9876543210");
    await expect(page.locator("#f-skills")).toHaveValue("Selenium, Playwright");
    await expect(page.locator(".tag").first()).toHaveText("from resume");
    await expect(page.locator(".banner")).toContainText("Notice period");

    await page.locator("#f-notice_period").fill("30 days");
    await profile.save();
    await expect(page).toHaveURL(/\/connections/); // Gmail isn't connected yet, so that comes next
    const saved = await (await page.request.get("/api/profile")).json();
    expect(saved.profile.notice_period).toBe("30 days");
    expect(saved.profile.experience_years).toBe(3.5);
  });

  test("TC-PROF-03 a Word resume works the same way and is labelled DOC", async ({ page, profile }) => {
    const docx = await (await page.request.get("/api/__test__/resume.docx")).body();
    await page.goto("/profile");
    await profile.upload("cv.docx", DOCX, docx);
    await expect(profile.heading("Check your details")).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator(".resume-list .file-ico")).toHaveText("DOC");
  });

  test("TC-PROF-04 an old .doc file is refused with instructions", async ({ page, profile }) => {
    await page.goto("/profile");
    await profile.upload("cv.doc", "application/msword", Buffer.from("old word file"));
    await profile.expectToast("aren't supported", "error");
  });

  test("TC-PROF-05 fake and wrong file types are refused by the server", async ({ page }) => {
    for (const [name, content, message] of [
      ["cv.docx", "not a zip", "valid Word"], ["cv.pdf", "not a pdf", "valid PDF"], ["cv.txt", "hello", "PDF or Word"],
    ]) {
      const res = await page.request.post("/api/resumes", {
        multipart: { label: "x", file: { name, mimeType: "application/octet-stream", buffer: Buffer.from(content) } },
      });
      expect(res.status()).toBe(400);
      expect((await res.json()).detail).toContain(message);
    }
  });

  test("TC-PROF-06 a file over 5 MB is refused", async ({ page }) => {
    const res = await page.request.post("/api/resumes", {
      multipart: { label: "x", file: { name: "big.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(5 * 1024 * 1024 + 1, "%PDF") } },
    });
    expect(res.status()).toBe(400);
    expect((await res.json()).detail).toContain("under 5 MB");
  });

  test("TC-PROF-07 a resume can be deleted", async ({ page, profile }) => {
    const pdf = await (await page.request.get("/api/__test__/resume.pdf")).body();
    await page.goto("/profile");
    await profile.upload("cv.pdf", "application/pdf", pdf);
    await page.getByRole("button", { name: "Cancel" }).click();
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Delete" }).click();
    await profile.expectToast("Resume deleted");
    await expect(page.getByText("Step 1 · Upload your resume")).toBeVisible();
  });

  test("TC-PROF-08 settings are saved and out-of-range values are limited", async ({ page }) => {
    const res = await page.request.put("/api/profile", {
      data: { profile: {}, settings: { min_score: 500, daily_cap: 0, followup_days: 1, max_followups: 9, auto_apply_score: 10 } },
    });
    const { settings } = await res.json();
    expect(settings).toMatchObject({ min_score: 100, daily_cap: 1, followup_days: 2, max_followups: 3, auto_apply_score: 50 });
  });
});
