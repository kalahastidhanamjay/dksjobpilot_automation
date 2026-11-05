// Page Object Model: tests say WHAT the user does; selectors live only here.
import { expect, type Locator, type Page } from "@playwright/test";

class BasePage {
  constructor(readonly page: Page) {}

  toast(kind: "info" | "error" = "info"): Locator {
    return this.page.locator(`.toast.${kind}`).last();
  }

  async expectToast(text: string | RegExp, kind: "info" | "error" = "info") {
    await expect(this.page.locator(`.toast.${kind}`).filter({ hasText: text }).first()).toBeVisible();
  }

  heading(name: string | RegExp): Locator {
    return this.page.getByRole("heading", { name });
  }
}

export class LoginPage extends BasePage {
  async goto() {
    await this.page.goto("/login");
  }

  async login(email: string, password: string) {
    await this.page.getByLabel("Email").fill(email);
    await this.page.locator("#password").fill(password);
    await this.page.getByRole("button", { name: "Log in" }).click();
  }
}

export class RegisterPage extends BasePage {
  async goto() {
    await this.page.goto("/register");
  }

  async enterDetails(name: string, email: string) {
    await this.page.getByLabel("Full name").fill(name);
    await this.page.getByLabel("Email").fill(email);
    await this.page.getByRole("button", { name: "Send verification code" }).click();
  }

  async enterCode(code: string) {
    await this.page.getByLabel("Verification code").fill(code);
    await this.page.getByRole("button", { name: "Verify email" }).click();
  }

  async setPassword(password: string, confirm = password) {
    await this.page.getByLabel("Password", { exact: true }).fill(password);
    await this.page.getByLabel("Confirm password").fill(confirm);
    await this.page.getByRole("button", { name: "Create account" }).click();
  }
}

export class ForgotPages extends BasePage {
  async request(email: string) {
    await this.page.goto("/forgot");
    await this.page.getByLabel("Email").fill(email);
    await this.page.getByRole("button", { name: "Send reset code" }).click();
  }

  async reset(code: string, password: string, confirm = password) {
    await this.page.getByLabel("Reset code").fill(code);
    await this.page.getByLabel("New password", { exact: true }).fill(password);
    await this.page.getByLabel("Confirm new password").fill(confirm);
    await this.page.getByRole("button", { name: "Update password" }).click();
  }
}

export class DashboardPage extends BasePage {
  readonly rows = this.page.locator(".row-item");
  readonly checklist = this.page.locator(".setup");

  async goto() {
    await this.page.goto("/dashboard");
  }

  async addJob(post: string) {
    await this.page.locator(".composer textarea").fill(post);
    await this.page.getByRole("button", { name: /Analyse & draft/ }).click();
  }

  stat(label: string): Locator {
    return this.page.locator(".stat").filter({ hasText: label }).locator(".stat-val");
  }
}

export class JobsPage extends BasePage {
  readonly rows = this.page.locator(".row-item");
  readonly search = this.page.getByLabel("Search jobs");
  readonly showing = this.page.locator(".pager .small");
  readonly clearFilters = this.page.getByRole("button", { name: "Clear filters" });

  async goto(query = "") {
    await this.page.goto(`/jobs${query}`);
    await expect(this.page.locator(".pager, .empty").first()).toBeVisible();
  }

  async filterBy(filter: "Status" | "Match score" | "Source" | "Sort by", value: string) {
    await this.page.getByLabel(filter, { exact: true }).selectOption(value);
  }

  tab(name: string): Locator {
    return this.page.locator("a.tab").filter({ hasText: name });
  }

  pageButton(n: number): Locator {
    return this.page.locator(".pager-num", { hasText: new RegExp(`^${n}$`) });
  }

  scores(): Promise<number[]> {
    return this.rows.locator(".ring span").allTextContents().then((t) => t.map(Number));
  }
}

export class ApplicationPage extends BasePage {
  readonly status = this.page.locator(".job-hero .pill").first();
  readonly score = this.page.locator(".job-hero .ring");
  readonly to = this.page.locator(".mail-field", { hasText: "To" }).locator("input");
  readonly subject = this.page.locator(".mail-field", { hasText: "Subject" }).locator("input");
  readonly attach = this.page.locator(".mail-field", { hasText: "Attach" }).locator("select");
  readonly body = this.page.locator(".mail textarea");
  readonly chat = this.page.locator("#chat");
  readonly followUp = this.page.locator("#followup");

  async goto(id: number) {
    await this.page.goto(`/applications/${id}`);
  }

  async expectStatus(label: string | RegExp) {
    await expect(this.status).toHaveText(label, { timeout: 15_000 });
  }

  button(name: string | RegExp): Locator {
    return this.page.getByRole("button", { name });
  }

  skill(name: string): Locator {
    return this.page.locator("label.check", { hasText: name }).locator("input");
  }

  async ask(question: string) {
    await this.chat.locator("textarea").fill(question);
    await this.chat.locator("textarea").press("Enter");
  }

  readonly recruiter = this.page.locator("#recruiter");

  /** Mark a reply through the "Who contacted you?" step (rejected is marked directly). */
  async markReply(button: "Got a reply" | "Interview" | "Offer", contact?: { name?: string; phone?: string }) {
    await this.button(new RegExp(`^${button}$`)).click();
    if (contact?.name !== undefined) await this.page.getByLabel("Name", { exact: true }).fill(contact.name);
    if (contact?.phone !== undefined) await this.page.getByLabel("Mobile", { exact: true }).fill(contact.phone);
    await this.button(/^Save & mark as/).click();
  }

  followUpSwitch(option: "Account setting" | "On" | "Off"): Locator {
    return this.followUp.locator(".seg button").filter({ hasText: option === "On" ? /^On$/ : option === "Off" ? /^Off$/ : option });
  }
}

export class ProfilePage extends BasePage {
  readonly fileInput = this.page.locator('input[type="file"]');
  readonly followupsToggle = this.page.getByRole("switch");

  async goto() {
    await this.page.goto("/profile");
    await expect(this.page.getByText("Account security")).toBeVisible();
  }

  field(label: string): Locator {
    return this.page.getByLabel(label, { exact: false }).first();
  }

  async upload(name: string, mimeType: string, buffer: Buffer) {
    await this.fileInput.setInputFiles({ name, mimeType, buffer });
    await this.page.getByRole("button", { name: /Upload/ }).click();
  }

  async save() {
    await this.page.getByRole("button", { name: "Save profile" }).click();
  }
}
