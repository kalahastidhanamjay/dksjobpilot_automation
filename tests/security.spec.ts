import { addJob, expect, jobPost, NEW_PASSWORD, readyAccount, signUp, test, uniqueEmail, WRONG_PASSWORD } from "../fixtures";

test.describe("Access control", () => {
  const protectedCalls: [string, string][] = [
    ["get", "/api/dashboard"], ["get", "/api/jobs"], ["get", "/api/profile"], ["get", "/api/connections"],
    ["get", "/api/applications/1"], ["post", "/api/account/password"],
  ];
  for (const [method, path] of protectedCalls) {
    test(`TC-SEC-01 ${method.toUpperCase()} ${path} needs a login`, async ({ request }) => {
      const res = method === "get" ? await request.get(path) : await request.post(path, { data: { current: WRONG_PASSWORD, password: NEW_PASSWORD, confirm: NEW_PASSWORD } });
      expect(res.status()).toBe(401);
    });
  }

  test("TC-SEC-02 another user's job, PDF and actions return 404 @smoke", async ({ page, account, browser, baseURL }) => {
    void account;
    const id = await addJob(page, jobPost({ company: "Secret Corp" }));

    const other = await browser.newContext({ baseURL });
    const stranger = await other.newPage();
    await signUp(stranger.request, uniqueEmail("stranger"));

    expect((await stranger.request.get(`/api/applications/${id}`)).status()).toBe(404);
    expect((await stranger.request.get(`/api/applications/${id}/resume.pdf`)).status()).toBe(404);
    expect((await stranger.request.post(`/api/applications/${id}/skip`)).status()).toBe(404);
    expect((await stranger.request.post(`/api/applications/${id}/chat`, { data: { message: "hi" } })).status()).toBe(404);

    const list = await (await stranger.request.get("/api/jobs?q=Secret")).json();
    expect(list.total).toBe(0);

    await stranger.goto(`/applications/${id}`);
    await expect(stranger.getByText("This application doesn't exist")).toBeVisible();
    await expect(stranger.getByText("Secret Corp")).toHaveCount(0);
    await other.close();
  });

  test("TC-SEC-03 a user can't delete another user's resume", async ({ page, account, browser, baseURL }) => {
    void account;
    const { resumes } = await (await page.request.get("/api/profile")).json();
    const other = await browser.newContext({ baseURL });
    const stranger = await other.newPage();
    await readyAccount(stranger.request, uniqueEmail("stranger"));
    expect((await stranger.request.delete(`/api/resumes/${resumes[0].id}`)).status()).toBe(404);
    await other.close();
  });

  test("TC-SEC-04 logging out ends the session", async ({ page, account }) => {
    void account;
    expect((await (await page.request.get("/api/me")).json()).user).not.toBeNull();
    await page.request.post("/api/auth/logout");
    expect((await (await page.request.get("/api/me")).json()).user).toBeNull();
    expect((await page.request.get("/api/dashboard")).status()).toBe(401);
  });

  test("TC-SEC-05 the session cookie can't be read by scripts", async ({ page, account }) => {
    void account;
    const cookies = await page.context().cookies();
    const session = cookies.find((c) => c.name === "session");
    expect(session?.httpOnly).toBe(true);
    expect(session?.sameSite).toBe("Lax");
  });

  test("TC-SEC-06 job post text is shown as text, never run as code", async ({ page, account, job }) => {
    void account;
    let alerted = false;
    page.on("dialog", (d) => { alerted = true; void d.dismiss(); });
    const id = await addJob(page, jobPost({ company: "Evil Co", extra: "<img src=x onerror=alert(1)><script>alert(2)</script>" }));
    await job.goto(id);
    await page.getByText("Original job post").click();
    await expect(page.locator("pre.post")).toContainText("<script>alert(2)</script>");
    expect(alerted).toBe(false);
  });
});
