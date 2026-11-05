import {
  expect, latestCode, MISMATCH_PASSWORD, NEW_PASSWORD, OTHER_PASSWORD, PASSWORD, signUp, test, uniqueEmail, WRONG_PASSWORD,
} from "../fixtures";

test.describe("Sign-up", () => {
  test("TC-AUTH-01 new user signs up in three steps @smoke", async ({ page, registerPage }) => {
    const email = uniqueEmail();
    await registerPage.goto();
    await registerPage.enterDetails("Priya Sharma", email);
    await expect(registerPage.heading("Check your inbox")).toBeVisible();

    await registerPage.enterCode(await latestCode(page.request, email));
    await expect(registerPage.heading("Set your password")).toBeVisible();
    await expect(page.locator(".verified-chip")).toContainText(email);

    await registerPage.setPassword(PASSWORD);
    await expect(page).toHaveURL(/\/profile/);
    await expect(page.getByText("Step 1 · Upload your resume")).toBeVisible();
  });

  test("TC-AUTH-02 password is not asked for before email is verified", async ({ page, registerPage }) => {
    await registerPage.goto();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await registerPage.enterDetails("No Password", uniqueEmail());
    await expect(registerPage.heading("Check your inbox")).toBeVisible();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
  });

  test("TC-AUTH-03 API refuses to create an account without verification", async ({ request }) => {
    await request.post("/api/auth/register/start", { data: { full_name: "Skipper", email: uniqueEmail() } });
    const res = await request.post("/api/auth/register/complete", { data: { password: PASSWORD, confirm: PASSWORD } });
    expect(res.status()).toBe(400);
    expect((await res.json()).detail).toContain("Verify your email");
  });

  test("TC-AUTH-04 wrong code shows attempts left", async ({ registerPage }) => {
    await registerPage.goto();
    await registerPage.enterDetails("Wrong Code", uniqueEmail());
    await registerPage.enterCode("000000");
    await registerPage.expectToast(/attempts? left|expired/, "error");
  });

  test("TC-AUTH-05 code locks after five wrong attempts", async ({ request }) => {
    const email = uniqueEmail();
    await request.post("/api/auth/register/start", { data: { full_name: "Locked", email } });
    const real = await latestCode(request, email);
    const wrong = real === "111111" ? "222222" : "111111";
    for (let i = 0; i < 5; i++) await request.post("/api/auth/register/verify", { data: { code: wrong } });
    const res = await request.post("/api/auth/register/verify", { data: { code: real } });
    expect(res.status()).toBe(400);
    expect((await res.json()).detail).toContain("Too many wrong attempts");
  });

  test("TC-AUTH-06 resending a code is rate limited", async ({ page, registerPage }) => {
    await registerPage.goto();
    await registerPage.enterDetails("Resend", uniqueEmail());
    await page.getByRole("button", { name: "send a new code" }).click();
    await registerPage.expectToast(/Please wait \d+ seconds/, "error");
  });

  test("TC-AUTH-07 passwords must match", async ({ page, registerPage }) => {
    const email = uniqueEmail();
    await registerPage.goto();
    await registerPage.enterDetails("Mismatch", email);
    await registerPage.enterCode(await latestCode(page.request, email));
    await registerPage.setPassword(PASSWORD, MISMATCH_PASSWORD);
    await registerPage.expectToast("Passwords must match", "error");
    await expect(page).toHaveURL(/\/register/);
  });

  test("TC-AUTH-08 an existing email can't sign up again", async ({ registerPage, request }) => {
    const email = uniqueEmail();
    await signUp(request, email);
    await registerPage.goto();
    await registerPage.enterDetails("Twice", email);
    await registerPage.expectToast("already exists", "error");
  });
});

test.describe("Login and logout", () => {
  test("TC-AUTH-09 logs in and out @smoke", async ({ page, loginPage, request }) => {
    const email = uniqueEmail();
    await signUp(request, email);
    await loginPage.goto();
    await loginPage.login(email, PASSWORD);
    await expect(page).toHaveURL(/\/dashboard/);
    await page.locator(".sidebar").getByRole("button", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });

  test("TC-AUTH-10 wrong password shows an error and stays on login", async ({ page, loginPage, request }) => {
    const email = uniqueEmail();
    await signUp(request, email);
    await loginPage.goto();
    await loginPage.login(email, WRONG_PASSWORD);
    await loginPage.expectToast("Wrong email or password", "error");
    await expect(page).toHaveURL(/\/login/);
  });

  test("TC-AUTH-11 login email is not case sensitive", async ({ page, loginPage, request }) => {
    const email = uniqueEmail();
    await signUp(request, email);
    await loginPage.goto();
    await loginPage.login(email.toUpperCase(), PASSWORD);
    await expect(page).toHaveURL(/\/dashboard/);
  });

  for (const path of ["/dashboard", "/jobs", "/profile", "/connections", "/applications/1"]) {
    test(`TC-AUTH-12 logged-out visitor to ${path} is sent to login`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login/);
    });
  }
});

test.describe("Session edge cases", () => {
  test("TC-AUTH-17 logging out right as a page loads stays logged out", async ({ page, account }) => {
    void account;
    for (let i = 0; i < 3; i++) {
      await page.goto("/dashboard");
      await page.locator(".sidebar").getByRole("button", { name: "Log out" }).click(); // while its session checks are in flight
      await expect(page).toHaveURL(/\/login/);
      await page.waitForTimeout(1500); // give any late answers time to arrive
      await expect(page).toHaveURL(/\/login/);
      await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
      await page.locator("#email").fill(account);
      await page.locator("#password").fill(PASSWORD);
      await page.getByRole("button", { name: "Log in" }).click();
      await expect(page).toHaveURL(/\/dashboard/);
    }
  });

  test("TC-AUTH-18 an expired session returns to login instead of loading forever", async ({ page, account }) => {
    void account;
    await page.goto("/dashboard");
    await expect(page.locator(".stats")).toBeVisible();
    await page.context().clearCookies(); // the session ends behind the app's back
    await page.locator(".sidebar").getByRole("link", { name: "Jobs" }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
  });
});

test.describe("Forgot and change password", () => {
  test("TC-AUTH-13 resets a forgotten password and alerts by email @smoke", async ({ page, forgotPages, loginPage, request }) => {
    const email = uniqueEmail();
    await signUp(request, email);
    await forgotPages.request(email);
    await forgotPages.expectToast("If an account exists");
    await expect(page).toHaveURL(/\/reset/);

    await forgotPages.reset(await latestCode(request, email), NEW_PASSWORD);
    await expect(page).toHaveURL(/\/dashboard/);
    const mails = await (await request.get(`/api/__test__/outbox?email=${encodeURIComponent(email)}`)).json();
    expect(mails.at(-1).subject).toContain("password was changed");

    await page.locator(".sidebar").getByRole("button", { name: "Log out" }).click();
    await loginPage.login(email, PASSWORD);
    await loginPage.expectToast("Wrong email or password", "error");
    await loginPage.login(email, NEW_PASSWORD);
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test("TC-AUTH-14 unknown email gets the same message and no mail", async ({ forgotPages, request }) => {
    const email = uniqueEmail("nobody");
    await forgotPages.request(email);
    await forgotPages.expectToast("If an account exists");
    expect(await (await request.get(`/api/__test__/outbox?email=${encodeURIComponent(email)}`)).json()).toEqual([]);
  });

  test("TC-AUTH-15 a reset code can only be used once", async ({ request }) => {
    const email = uniqueEmail();
    await signUp(request, email);
    await request.post("/api/auth/logout");
    await request.post("/api/auth/forgot", { data: { email } });
    const code = await latestCode(request, email);
    await request.post("/api/auth/reset", { data: { code, password: NEW_PASSWORD, confirm: NEW_PASSWORD } });
    const again = await request.post("/api/auth/reset", { data: { code, password: OTHER_PASSWORD, confirm: OTHER_PASSWORD } });
    expect(again.status()).toBe(400);
  });

  test("TC-AUTH-16 change password needs the current password", async ({ page, account, profile }) => {
    void account;
    await profile.goto();
    await page.locator("#cur").fill(WRONG_PASSWORD);
    await page.locator("#np").fill(NEW_PASSWORD);
    await page.locator("#cp").fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Change password" }).click();
    await profile.expectToast("current password isn't right", "error");

    await page.locator("#cur").fill(PASSWORD);
    await page.getByRole("button", { name: "Change password" }).click();
    await profile.expectToast("Password changed");
  });
});
