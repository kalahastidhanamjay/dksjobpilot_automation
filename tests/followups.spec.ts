import type { Page } from "@playwright/test";
import { addJob, expect, jobPost, test } from "../fixtures";

/** An application that was sent `days` ago, after the scheduled reminder job has run. */
async function sentDaysAgo(page: Page, days: number): Promise<number> {
  const id = await addJob(page, jobPost());
  const res = await page.request.put(`/api/applications/${id}/draft`, {
    data: { email_to: "hr@acme.example", email_subject: "Application", email_body: "Hello", attachment: "tailored", send: true },
  });
  expect(res.ok()).toBeTruthy();
  await page.request.post("/api/__test__/age", { data: { app_id: id, days } });
  return id;
}

const sentCount = async (page: Page, email: string) =>
  (await (await page.request.get(`/api/__test__/sent?email=${encodeURIComponent(email)}`)).json()).length;

test.describe("Follow-ups", () => {
  test("TC-FU-01 after 8 days the app reminds but never sends by itself @smoke", async ({ page, account, job }) => {
    const id = await sentDaysAgo(page, 8);
    expect(await sentCount(page, account)).toBe(1); // only the application itself
    await job.goto(id);
    await expect(job.followUp).toContainText("It's been 8 days");
    await expect(page.locator(".timeline")).toContainText("followup due");
  });

  test("TC-FU-02 before the reminder date the page says to wait", async ({ page, account, job }) => {
    void account;
    const id = await sentDaysAgo(page, 2);
    await job.goto(id);
    await expect(job.followUp).toContainText("we'll remind you after 7 days");
  });

  test("TC-FU-03 a follow-up is drafted, edited and sent in the same thread", async ({ page, account, job }) => {
    const id = await sentDaysAgo(page, 8);
    await job.goto(id);
    await job.button("Draft a follow-up").click();
    const body = job.followUp.locator("textarea");
    await expect(body).toHaveValue(/Following up on my application/);
    await body.fill("Edited follow-up.");
    await job.button("Send follow-up").click();
    await job.expectToast("Follow-up sent");
    await job.expectStatus("Followed up");

    const sent = await (await page.request.get(`/api/__test__/sent?email=${encodeURIComponent(account)}`)).json();
    expect(sent).toHaveLength(2);
    expect(sent[1].body).toBe("Edited follow-up.");
    expect(sent[1].thread).toBe("thread-1");
    expect(sent[1].subject).toBe("Re: Application");
  });

  test("TC-FU-04 the follow-up limit stops further drafts", async ({ page, account, job }) => {
    void account;
    const id = await sentDaysAgo(page, 8);
    await job.goto(id);
    await job.button("Draft a follow-up").click();
    await job.button("Send follow-up").click();
    await job.expectStatus("Followed up");
    await expect(job.followUp).toContainText("that's your limit");
    await expect(job.button("Draft a follow-up")).toHaveCount(0);
  });

  test("TC-FU-05 a draft can be discarded", async ({ page, account, job }) => {
    void account;
    const id = await sentDaysAgo(page, 8);
    await job.goto(id);
    await job.button("Draft a follow-up").click();
    await job.button("Discard").click();
    await expect(job.button("Draft a follow-up")).toBeVisible();
  });
});

test.describe("Follow-up switches", () => {
  test("TC-FU-06 turning a job off blocks drafting and sending", async ({ page, account, job }) => {
    void account;
    const id = await sentDaysAgo(page, 8);
    await job.goto(id);
    await job.followUpSwitch("Off").click();
    await expect(job.followUp).toContainText("Follow-ups are off for this job");
    await expect(job.button("Draft a follow-up")).toHaveCount(0);
    const res = await page.request.post(`/api/applications/${id}/followup/send`, { data: { subject: "x", body: "y" } });
    expect(res.status()).toBe(400);
  });

  test("TC-FU-07 the account switch stops reminders", async ({ page, account, profile, job }) => {
    void account;
    await profile.goto();
    await page.locator(".toggle-track").click();
    await expect(profile.followupsToggle).not.toBeChecked();
    await expect(page.getByText("Remind me to follow up after")).toHaveCount(0);
    await profile.save();
    await profile.expectToast("Profile saved");

    const id = await sentDaysAgo(page, 8);
    await job.goto(id);
    await expect(job.followUp).toContainText("Follow-ups are off");
    await expect(page.locator(".timeline")).not.toContainText("followup due");
  });

  test("TC-FU-08 a job set to On overrides the account switch; reset follows it again", async ({ page, account, job }) => {
    void account;
    await page.request.put("/api/profile", { data: { profile: {}, settings: { followups_enabled: false } } });
    const id = await sentDaysAgo(page, 8);
    await job.goto(id);
    await expect(job.followUpSwitch("Account setting")).toHaveText("Account setting (off)");
    await job.followUpSwitch("On").click();
    await expect(job.button("Draft a follow-up")).toBeVisible();
    await job.followUpSwitch("Account setting").click();
    await expect(job.followUp).toContainText("Follow-ups are off");
  });

  test("TC-FU-09 marking a reply removes the follow-up card", async ({ page, account, job }) => {
    void account;
    const id = await sentDaysAgo(page, 8);
    await job.goto(id);
    await job.markReply("Got a reply");
    await job.expectStatus("Replied");
    await expect(job.followUp).toHaveCount(0);
  });
});
