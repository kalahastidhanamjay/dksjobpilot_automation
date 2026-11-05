// Custom fixtures: each test gets a brand-new user, so tests never share data and can run in parallel.
import { randomUUID } from "node:crypto";
import { expect, test as base, type APIRequestContext, type Page } from "@playwright/test";
import { env } from "../env";
import { ApplicationPage, DashboardPage, ForgotPages, JobsPage, LoginPage, ProfilePage, RegisterPage } from "../pages";

// Test-user credentials come from .env (see .env.example) - never hard-coded
export const PASSWORD = env("E2E_PASSWORD");
export const NEW_PASSWORD = env("E2E_NEW_PASSWORD");
export const OTHER_PASSWORD = env("E2E_OTHER_PASSWORD");
export const MISMATCH_PASSWORD = env("E2E_MISMATCH_PASSWORD");
export const WRONG_PASSWORD = env("E2E_WRONG_PASSWORD");
const EMAIL_DOMAIN = env("E2E_EMAIL_DOMAIN");
const API_RESUME_NAME = "resume.pdf";

export function uniqueEmail(prefix = "user"): string {
  return `${prefix}.${randomUUID().slice(0, 8)}@${EMAIL_DOMAIN}`;
}

/** The OTP a user would read from their inbox (polled: it arrives just after the request returns). */
export async function latestCode(request: APIRequestContext, email: string): Promise<string> {
  let code: string | null = null;
  await expect.poll(async () => {
    code = (await (await request.get(`/api/__test__/code?email=${encodeURIComponent(email)}`)).json()).code;
    return code;
  }).not.toBeNull();
  return code as unknown as string;
}

/** Sign up through the API, which is much faster than the UI. The browser context becomes logged in. */
export async function signUp(request: APIRequestContext, email: string, name = "Test User") {
  expect((await request.post("/api/auth/register/start", { data: { full_name: name, email } })).ok()).toBeTruthy();
  const code = await latestCode(request, email);
  expect((await request.post("/api/auth/register/verify", { data: { code } })).ok()).toBeTruthy();
  const done = await request.post("/api/auth/register/complete", { data: { password: PASSWORD, confirm: PASSWORD } });
  expect(done.ok()).toBeTruthy();
}

/** A ready-to-apply account: profile, resume and (stubbed) Gmail connection. */
export async function readyAccount(request: APIRequestContext, email: string, settings: Record<string, unknown> = {}) {
  await signUp(request, email);
  await request.put("/api/profile", {
    data: { profile: { full_name: "Test User", skills: "Selenium, Java" }, settings: { min_score: 60, daily_cap: 20, ...settings } },
  });
  const pdf = await (await request.get("/api/__test__/resume.pdf")).body();
  const upload = await request.post("/api/resumes", {
    multipart: { label: "General", file: { name: API_RESUME_NAME, mimeType: "application/pdf", buffer: pdf } },
  });
  expect(upload.ok()).toBeTruthy();
  await request.post("/api/__test__/connect-gmail", { data: { email } });
}

interface PostOptions {
  title?: string;
  company?: string;
  score?: number;
  apply?: string | null;
  link?: string;
  recruiter?: string;
  phone?: string;
  extra?: string;
}

/** A job post the stubbed AI understands; the company is unique unless given, so posts don't de-duplicate. */
export function jobPost(o: PostOptions = {}): string {
  const company = o.company ?? `Acme ${randomUUID().slice(0, 6)}`;
  const apply = o.apply === undefined ? "hr@acme.example" : o.apply;
  return [
    `Title: ${o.title ?? "QA Automation Engineer"}`, `Company: ${company}`, `Score: ${o.score ?? 85}`,
    apply ? `Apply: ${apply}` : "", o.link ? `Link: ${o.link}` : "",
    o.recruiter ? `Recruiter: ${o.recruiter}` : "", o.phone ? `Phone: ${o.phone}` : "", o.extra ?? "", "We are hiring, please share your resume.",
  ].filter(Boolean).join("\n");
}

/** Add a job through the API and wait until analysis finishes. Returns the application id. */
export async function addJob(page: Page, post: string, waitFor = "pending_approval"): Promise<number> {
  const res = await page.request.post("/api/jobs", { data: { raw_text: post, source: "linkedin_post" } });
  const { id } = await res.json();
  await expect.poll(async () => (await (await page.request.get(`/api/applications/${id}`)).json()).status, { timeout: 15_000 }).toBe(waitFor);
  return id;
}

type Fixtures = {
  loginPage: LoginPage;
  registerPage: RegisterPage;
  forgotPages: ForgotPages;
  dashboard: DashboardPage;
  jobs: JobsPage;
  job: ApplicationPage;
  profile: ProfilePage;
  /** Email of a logged-in, ready-to-apply user (uses this test's browser context). */
  account: string;
};

export const test = base.extend<Fixtures>({
  loginPage: async ({ page }, use) => use(new LoginPage(page)),
  registerPage: async ({ page }, use) => use(new RegisterPage(page)),
  forgotPages: async ({ page }, use) => use(new ForgotPages(page)),
  dashboard: async ({ page }, use) => use(new DashboardPage(page)),
  jobs: async ({ page }, use) => use(new JobsPage(page)),
  job: async ({ page }, use) => use(new ApplicationPage(page)),
  profile: async ({ page }, use) => use(new ProfilePage(page)),
  // Sign-up + profile + resume + Gmail stub: its own time budget, so a slow machine moment can't fail the test itself
  account: [async ({ page }, use) => {
    const email = uniqueEmail();
    await readyAccount(page.request, email);
    await use(email);
  }, { timeout: 60_000 }],
});

export { expect };
