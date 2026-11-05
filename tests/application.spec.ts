import { addJob, expect, jobPost, test } from "../fixtures";

test.describe("Adding a job", () => {
  test("TC-JOB-01 a pasted post is analysed and appears on the dashboard @smoke", async ({ page, account, dashboard }) => {
    void account;
    await dashboard.goto();
    await dashboard.addJob(jobPost({ title: "SDET", company: "Globex", score: 91 }));
    await dashboard.expectToast("analysing the post");
    await expect(dashboard.rows.filter({ hasText: "Globex" }).locator(".row-status")).toHaveText("Needs approval", { timeout: 15_000 });
    await expect(dashboard.rows.filter({ hasText: "Globex" }).locator(".ring")).toHaveText("91");
    await expect(page.locator(".sidebar .nav-badge")).toBeVisible();
  });

  test("TC-JOB-02 a very short post is rejected", async ({ account, dashboard }) => {
    void account;
    await dashboard.goto();
    await dashboard.addJob("too short");
    await dashboard.expectToast("Paste the full post", "error");
  });

  test("TC-JOB-03 the same post can't be added twice", async ({ account, dashboard, page }) => {
    void account;
    const post = jobPost();
    await addJob(page, post);
    await dashboard.goto();
    await dashboard.addJob(post);
    await dashboard.expectToast("already added this post");
  });

  test("TC-JOB-04 the same company and role from another source is marked duplicate", async ({ account, page, job }) => {
    void account;
    await addJob(page, jobPost({ company: "Initech", title: "SDET" }));
    const id = await addJob(page, jobPost({ company: "Initech", title: "SDET", extra: "Reposted on Naukri" }), "skipped");
    await job.goto(id);
    await expect(page.locator(".banner", { hasText: /Duplicate of application/ })).toBeVisible();
  });

  test("TC-JOB-05 text that isn't a job is skipped", async ({ account, page, job }) => {
    void account;
    const id = await addJob(page, jobPost({ extra: "NOTAJOB" }), "skipped");
    await job.goto(id);
    await expect(page.locator(".banner", { hasText: "doesn't look like a job posting" })).toBeVisible();
  });

  test("TC-JOB-06 an AI failure can be retried", async ({ account, page, job }) => {
    void account;
    const id = await addJob(page, jobPost({ extra: "LLMFAIL" }), "failed");
    await job.goto(id);
    await job.expectStatus("Failed");
    await expect(page.locator(".banner", { hasText: "All AI models busy" })).toBeVisible();
    await expect(job.button("Re-process")).toBeVisible();
  });
});

test.describe("Review and send", () => {
  test("TC-APP-01 draft is reviewed, edited and sent with the tailored resume @smoke", async ({ page, account, job }) => {
    const id = await addJob(page, jobPost({ company: "Hooli", apply: "jobs@hooli.example" }));
    await job.goto(id);
    await job.expectStatus("Needs approval");
    await expect(job.to).toHaveValue("jobs@hooli.example");
    await expect(job.attach).toHaveValue("tailored");

    await job.subject.fill("Application - edited subject");
    await job.body.fill("Dear Team,\n\nMy edited email.");
    await job.button("Send application").click();
    await job.expectToast("Applied");
    await job.expectStatus("Applied");

    const [sent] = await (await page.request.get(`/api/__test__/sent?email=${encodeURIComponent(account)}`)).json();
    expect(sent.to).toBe("jobs@hooli.example");
    expect(sent.subject).toBe("Application - edited subject");
    expect(sent.body).toContain("My edited email.");
    expect(sent.attachment).toMatch(/_Resume\.pdf$/);
  });

  test("TC-APP-02 a saved draft survives a reload", async ({ page, account, job }) => {
    void account;
    const id = await addJob(page, jobPost());
    await job.goto(id);
    await job.subject.fill("Saved subject");
    await job.button("Save draft").click();
    await job.expectToast("Draft saved");
    await page.reload();
    await expect(job.subject).toHaveValue("Saved subject");
  });

  test("TC-APP-03 the original resume can be attached instead", async ({ page, account, job }) => {
    const id = await addJob(page, jobPost());
    await job.goto(id);
    await job.attach.selectOption({ label: "Original: General — resume.pdf" });
    await job.button("Send application").click();
    await job.expectStatus("Applied");
    const [sent] = await (await page.request.get(`/api/__test__/sent?email=${encodeURIComponent(account)}`)).json();
    expect(sent.attachment).toBe("resume.pdf");
  });

  test("TC-APP-04 sending stops at the daily cap", async ({ page, account, job }) => {
    void account;
    await page.request.put("/api/profile", { data: { profile: {}, settings: { daily_cap: 1 } } });
    const first = await addJob(page, jobPost());
    const second = await addJob(page, jobPost());
    await job.goto(first);
    await job.button("Send application").click();
    await job.expectStatus("Applied");
    await job.goto(second);
    await job.button("Send application").click();
    await job.expectToast("Daily cap of 1 reached", "error");
    await job.expectStatus("Needs approval");
  });

  test("TC-APP-05 sending without Gmail connected asks to connect", async ({ page, account, job }) => {
    void account;
    const id = await addJob(page, jobPost());
    await page.request.post("/api/connections/google/disconnect");
    await job.goto(id);
    await expect(page.getByText("From Gmail (not connected)")).toBeVisible();
  });

  test("TC-APP-06 a job can be skipped", async ({ page, account, job }) => {
    void account;
    const id = await addJob(page, jobPost());
    await job.goto(id);
    await job.button("Skip job").click();
    await job.expectStatus("Skipped");
  });

  test("TC-APP-07 a sent application can't be edited or re-sent", async ({ page, account, job }) => {
    void account;
    const id = await addJob(page, jobPost());
    await job.goto(id);
    await job.button("Send application").click();
    await job.expectStatus("Applied");
    await expect(job.button("Send application")).toHaveCount(0);
    const res = await page.request.put(`/api/applications/${id}/draft`, {
      data: { email_to: "x@y.z", email_subject: "x", email_body: "x", send: true },
    });
    expect(res.status()).toBe(400);
  });
});

test.describe("Tailored resume", () => {
  test("TC-RES-01 the tailored PDF opens", async ({ page, account, job }) => {
    void account;
    const id = await addJob(page, jobPost());
    await job.goto(id);
    await expect(page.getByRole("link", { name: "Preview tailored resume" })).toBeVisible();
    const pdf = await page.request.get(`/api/applications/${id}/resume.pdf`);
    expect(pdf.headers()["content-type"]).toContain("application/pdf");
    expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
  });

  test("TC-RES-02 only ticked skills are added, to the resume and the profile", async ({ page, account, job }) => {
    void account;
    const id = await addJob(page, jobPost());
    await job.goto(id);
    const add = job.button("Add ticked skills");
    await expect(add).toBeDisabled();
    await job.skill("Cypress").check();
    await add.click();
    await job.expectToast("Added Cypress");
    await expect(job.skill("Cypress")).toHaveCount(0);
    await expect(job.skill("Python")).toBeVisible();
    const { profile } = await (await page.request.get("/api/profile")).json();
    expect(profile.skills).toContain("Cypress");
    expect(profile.skills).not.toContain("Python");
  });

  test("TC-RES-03 skills the job didn't ask about can't be injected", async ({ page, account }) => {
    void account;
    const id = await addJob(page, jobPost());
    await page.request.post(`/api/applications/${id}/skills`, { data: { skills: ["Rocket Science"] } });
    const { profile } = await (await page.request.get("/api/profile")).json();
    expect(profile.skills).not.toContain("Rocket Science");
  });
});

test.describe("Low scores and portal jobs", () => {
  test("TC-LOW-01 low score is skipped, and Apply anyway prepares it without sending", async ({ page, account, job }) => {
    const id = await addJob(page, jobPost({ score: 40 }), "skipped");
    await job.goto(id);
    await expect(page.locator(".banner", { hasText: "Score 40 is below your minimum of 60" })).toBeVisible();
    await job.button("Apply anyway").click();
    await job.expectStatus("Needs approval");
    await expect(job.body).toContainText("Please find my resume attached");
    expect(await (await page.request.get(`/api/__test__/sent?email=${encodeURIComponent(account)}`)).json()).toEqual([]);
  });

  test("TC-LOW-02 a post with no email becomes a portal job", async ({ page, account, job }) => {
    void account;
    const id = await addJob(page, jobPost({ apply: null, link: "https://careers.example/apply" }), "needs_portal");
    await job.goto(id);
    await job.expectStatus("Apply on portal");
    await expect(page.getByRole("link", { name: "Open application page" })).toHaveAttribute("href", "https://careers.example/apply");
    await job.button("I applied").click();
    await job.expectStatus("Applied");
  });
});

test.describe("Job chat", () => {
  test("TC-CHAT-01 a suggested question gets an answer that persists", async ({ page, account, job }) => {
    void account;
    const id = await addJob(page, jobPost({ score: 40 }), "skipped");
    await job.goto(id);
    await job.button("Why is my score low?").click();
    await expect(job.chat.locator(".msg.ai .bubble")).toContainText("Stub answer to: Why is my score low?");
    await page.reload();
    await expect(job.chat.locator(".msg.me .bubble")).toHaveText("Why is my score low?");
  });

  test("TC-CHAT-02 new facts in chat can update the score", async ({ account, page, job }) => {
    void account;
    const id = await addJob(page, jobPost({ score: 70 }));
    await job.goto(id);
    await job.ask("I have used Cypress for 6 months");
    await expect(job.chat.locator(".msg.ai .bubble").last()).toContainText("Score updated 70 → 95");
    await expect(job.score).toContainText("95");
  });

  test("TC-CHAT-03 chat can rewrite the draft while it is unsent", async ({ account, page, job }) => {
    void account;
    const id = await addJob(page, jobPost());
    await job.goto(id);
    await job.ask("Make the email shorter");
    await expect(job.body).toHaveValue(/Dear Team,\n\nA shorter email\./);
  });

  test("TC-CHAT-04 empty messages are not sent", async ({ page, account, job }) => {
    void account;
    const id = await addJob(page, jobPost());
    await job.goto(id);
    await job.ask("   ");
    await expect(job.chat.locator(".msg")).toHaveCount(0);
    const res = await page.request.post(`/api/applications/${id}/chat`, { data: { message: "   " } });
    expect(res.status()).toBe(400);
  });
});

test.describe("Status tracking", () => {
  for (const [button, label] of [["Got a reply", "Replied"], ["Interview", "Interview"], ["Offer", "Offer"]] as const) {
    test(`TC-STAT-01 marking "${button}" updates the status`, async ({ page, account, job }) => {
      void account;
      const id = await addJob(page, jobPost());
      await job.goto(id);
      await job.button("Send application").click();
      await job.expectStatus("Applied");
      await job.markReply(button);
      await job.expectStatus(label);
    });
  }

  test(`TC-STAT-01 marking "Rejected" updates the status`, async ({ page, account, job }) => {
    void account;
    const id = await addJob(page, jobPost());
    await job.goto(id);
    await job.button("Send application").click();
    await job.expectStatus("Applied");
    await job.button(/^Rejected$/).click();
    await job.expectStatus("Rejected");
  });
});

test.describe("Recruiter contact", () => {
  test("TC-REC-01 name and mobile in the post are saved, with call and WhatsApp links @smoke", async ({ page, account, job }) => {
    void account;
    const id = await addJob(page, jobPost({ recruiter: "Reshma S", phone: "98765 43210" }));
    await job.goto(id);
    await expect(job.recruiter).toContainText("Reshma S");
    await expect(job.recruiter.getByRole("link", { name: "98765 43210" })).toHaveAttribute("href", "tel:9876543210");
    await expect(job.recruiter.getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", "https://wa.me/919876543210");
    await expect(job.recruiter.getByRole("link", { name: "hr@acme.example" })).toHaveAttribute("href", "mailto:hr@acme.example");
  });

  test("TC-REC-02 a number the AI makes up (not in the post) is not saved", async ({ page, account, job }) => {
    void account;
    const id = await addJob(page, jobPost({ recruiter: "Ghost", extra: "INVENT_PHONE" }));
    await job.goto(id);
    await expect(job.recruiter).toContainText("Ghost");
    await expect(job.recruiter).not.toContainText("11111 22222");
    expect((await (await page.request.get(`/api/applications/${id}`)).json()).recruiter.phone).toBe("");
  });

  test("TC-REC-03 when HR calls, their name and number are saved with the status", async ({ page, account, job }) => {
    void account;
    const id = await addJob(page, jobPost());
    await job.goto(id);
    await job.button("Send application").click();
    await job.expectStatus("Applied");
    await job.markReply("Interview", { name: "Priya HR", phone: "+91 90000 11111" });
    await job.expectStatus("Interview");
    await expect(job.recruiter).toContainText("Priya HR");
    await expect(job.recruiter).toContainText("+91 90000 11111");
    await expect(page.locator(".timeline")).toContainText("recruiter updated");
  });

  test("TC-REC-04 contact can be added and edited, and bad numbers are refused", async ({ page, account, job, jobs }) => {
    void account;
    const id = await addJob(page, jobPost({ apply: null, link: "https://careers.example" }), "needs_portal");
    await job.goto(id);
    await expect(job.recruiter).toContainText("No recruiter details in the post");
    await job.recruiter.getByRole("button", { name: "Add" }).click();
    await page.locator("#rec-name").fill("Arjun K");
    await page.locator("#rec-phone").fill("12ab");
    await job.recruiter.getByRole("button", { name: "Save" }).click();
    await job.expectToast("phone number doesn't look right", "error");
    await page.locator("#rec-phone").fill("98480 22338");
    await job.recruiter.getByRole("button", { name: "Save" }).click();
    await job.expectToast("Recruiter contact saved");
    await expect(job.recruiter).toContainText("Arjun K");

    await jobs.goto("?q=arjun");
    await expect(jobs.rows).toHaveCount(1);
    await expect(jobs.rows.first()).toContainText("Arjun K");
  });
});
