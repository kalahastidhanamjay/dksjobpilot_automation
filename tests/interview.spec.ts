import { addJob, expect, jobPost, signUp, test, uniqueEmail } from "../fixtures";
import type { ApplicationPage } from "../pages";
import type { Page } from "@playwright/test";

/** An applied job marked "Interview", open on its page. */
async function interviewedJob(page: Page, job: ApplicationPage, company = "Acme Labs"): Promise<number> {
  const id = await addJob(page, jobPost({ company }));
  await job.goto(id);
  await job.button("Send application").click();
  await job.expectStatus("Applied");
  await job.markReply("Interview", { name: "", phone: "" });
  await job.expectStatus("Interview");
  return id;
}

const card = (page: Page) => page.locator("#questions");

test.describe("Interview questions", () => {
  test("TC-IQ-01 questions pasted after an interview are saved one per line @smoke", async ({ page, account, job }) => {
    void account;
    await interviewedJob(page, job);
    await card(page).getByLabel(/Questions they asked/).fill("1. Tell me about yourself\n2) Explain the Page Object Model\n- tell me about yourself\n\n");
    await card(page).getByLabel("Round").selectOption("Technical");
    await job.button("Save questions").click();
    await job.expectToast("Saved 2 questions");
    await expect(card(page).locator(".iq")).toHaveCount(2);
    await expect(card(page).locator(".iq-q").first()).toHaveText("Tell me about yourself");
    await expect(card(page).locator(".iq").first()).toContainText("Technical");
  });

  test("TC-IQ-02 the card only appears once you've heard back", async ({ page, account, job }) => {
    void account;
    const id = await addJob(page, jobPost());
    await job.goto(id);
    await expect(job.status).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    await job.button("Send application").click();
    await job.expectStatus("Applied");
    await expect(card(page)).toHaveCount(0);
    await job.markReply("Interview", { name: "", phone: "" });
    await expect(card(page)).toBeVisible();
  });

  test("TC-IQ-03 add my answer, then get a suggested answer", async ({ page, account, job }) => {
    void account;
    await interviewedJob(page, job);
    await card(page).getByLabel(/Questions they asked/).fill("What is a flaky test?");
    await job.button("Save questions").click();
    const item = card(page).locator(".iq").first();
    await item.getByRole("button", { name: "Add my answer" }).click();
    await item.getByLabel("Your answer").fill("A test that passes and fails without code changes.");
    await item.getByRole("button", { name: "Save", exact: true }).click();
    await expect(item.locator(".iq-ans.mine")).toContainText("passes and fails");
    await item.getByRole("button", { name: "Improve my answer" }).click();
    await expect(item.locator(".iq-ans.ai")).toContainText("Stub suggested answer for: What is a flaky test?");
    await expect(item.locator(".iq-tip")).toContainText("Give one real example");
  });

  test("TC-IQ-04 the Interview prep page collects questions from every job, with search and round filter", async ({ page, account, job }) => {
    void account;
    const a = await interviewedJob(page, job, "Acme Labs");
    await page.request.post(`/api/applications/${a}/questions`, { data: { text: "Explain REST\nWhy this company?", round: "HR" } });
    const b = await interviewedJob(page, job, "Beta Corp");
    await page.request.post(`/api/applications/${b}/questions`, { data: { text: "Explain Selenium Grid", round: "Technical" } });

    await page.locator(".sidebar").getByRole("link", { name: "Interview prep" }).click();
    await expect(page).toHaveURL(/\/interview-prep/);
    await expect(page.locator(".iq")).toHaveCount(3);
    await page.getByLabel("Search questions").fill("selenium");
    await expect(page.locator(".iq")).toHaveCount(1);
    await expect(page.locator(".iq").first()).toContainText("Beta Corp");
    await page.getByLabel("Search questions").fill("");
    await page.getByLabel("Round").selectOption("HR");
    await expect(page.locator(".iq")).toHaveCount(2);
    await page.locator(".iq").first().getByRole("link", { name: /Acme Labs/ }).click();
    await expect(page).toHaveURL(new RegExp(`/applications/${a}$`));
  });

  test("TC-IQ-05 practice mode hides answers until revealed", async ({ page, account, job }) => {
    void account;
    const id = await interviewedJob(page, job);
    await page.request.post(`/api/applications/${id}/questions`, { data: { text: "What is CI?" } });
    const q = (await (await page.request.get(`/api/applications/${id}`)).json()).interview_questions[0];
    await page.request.put(`/api/questions/${q.id}`, { data: { my_answer: "Continuous integration" } });
    await page.goto("/interview-prep");
    await expect(page.locator(".iq-ans.mine")).toBeVisible();
    await page.getByRole("switch").check({ force: true });
    await expect(page.locator(".iq-ans.mine")).toHaveCount(0);
    await page.getByRole("button", { name: "Show answer" }).click();
    await expect(page.locator(".iq-ans.mine")).toContainText("Continuous integration");
  });

  test("TC-IQ-06 a question can be removed", async ({ page, account, job }) => {
    void account;
    await interviewedJob(page, job);
    await card(page).getByLabel(/Questions they asked/).fill("Q1: First?\nQ2: Second?");
    await job.button("Save questions").click();
    await expect(card(page).locator(".iq")).toHaveCount(2);
    page.once("dialog", (d) => void d.accept());
    await card(page).locator(".iq").first().getByRole("button", { name: "Remove question" }).click();
    await expect(card(page).locator(".iq")).toHaveCount(1);
    await expect(card(page).locator(".iq-q")).toHaveText("Second?");
  });

  test("TC-IQ-07 another user can't read or change your questions", async ({ page, account, job, browser, baseURL }) => {
    void account;
    const id = await interviewedJob(page, job);
    await page.request.post(`/api/applications/${id}/questions`, { data: { text: "Secret question?" } });
    const q = (await (await page.request.get(`/api/applications/${id}`)).json()).interview_questions[0];

    const other = await browser.newContext({ baseURL });
    await signUp(other.request, uniqueEmail("intruder"));
    expect((await (await other.request.get("/api/questions")).json()).total).toBe(0);
    expect((await other.request.put(`/api/questions/${q.id}`, { data: { my_answer: "x" } })).status()).toBe(404);
    expect((await other.request.post(`/api/questions/${q.id}/suggest`)).status()).toBe(404);
    expect((await other.request.delete(`/api/questions/${q.id}`)).status()).toBe(404);
    await other.close();
  });
});
