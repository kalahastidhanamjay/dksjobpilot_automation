# DKsJobPilot — Playwright tests

End-to-end tests in TypeScript with Playwright: 107 test runs across 8 spec files, on desktop and a phone viewport.

Each run uses the **real frontend** and the **real backend code** (routes, auth, sessions, OTP logic, database,
PDF generation). Only the outside services are stubbed: the AI, Gmail sending and SMTP. That makes runs fast, free and
repeatable, and they never email anyone.

## Run

Prerequisites: Node 20, pnpm, Chrome, and the backend and frontend projects next to this folder with dependencies installed.

```bash
pnpm install
cp .env.example .env   # then fill in every value (see "Credentials and settings" below)
pnpm test              # everything, about 3 minutes
pnpm test:smoke        # only the @smoke tests
pnpm test:headed       # watch the browser
pnpm test:ui           # Playwright's interactive UI mode
pnpm report            # open the last HTML report
```

Playwright starts both servers itself on spare ports (API 8010, UI 5199), with a temporary database that is thrown away.
Your real data and running services are not touched. Set `BACKEND_DIR`, `FRONTEND_DIR` or `BACKEND_PYTHON` in `.env` if the projects live elsewhere.

## Credentials and settings

No password, key or other confidential value is written in the code. They all live in `.env`, which is git-ignored:

| Variable | What it is |
|---|---|
| `E2E_PASSWORD`, `E2E_NEW_PASSWORD`, `E2E_OTHER_PASSWORD` | Passwords for the made-up test users |
| `E2E_MISMATCH_PASSWORD`, `E2E_WRONG_PASSWORD` | Deliberately wrong values for negative tests |
| `E2E_EMAIL_DOMAIN` | Domain for generated test emails (keep `example.com`) |
| `E2E_SECRET_KEY`, `E2E_ENCRYPTION_KEY` | Test-only backend keys for sessions and token encryption |
| `API_PORT`, `WEB_PORT`, `BACKEND_DIR`, `FRONTEND_DIR`, `BACKEND_PYTHON` | Where the servers run and where the projects are |

- `.env.example` lists every name with instructions and no values; it is the only one committed.
- `env.ts` loads `.env` and stops the run with a clear message if a required value is missing.
- In CI, set the same names as pipeline secrets; values already in the environment take priority over the file.
- The test server sets every backend secret itself before the backend starts, so the backend's own `.env`
  (real AI key, SMTP password, production keys) is never loaded into a test run.

## Structure

```
playwright.config.ts   projects (desktop, phone), servers, retries, traces
env.ts                 loads .env; env() for required values, envOr() for defaults
.env.example           every setting and credential name, no values (copy to .env)
server/test_server.py  real backend + stubs + /api/__test__ helpers (OTP lookup, sent mail, time travel, seeding)
pages/index.ts         Page Object Model: all selectors live here
fixtures/index.ts      custom fixtures and helpers: fresh user per test, job post builder
tests/
  auth.spec.ts         sign-up with OTP, login, logout, forgot/reset/change password
  application.spec.ts  adding jobs, review and send, tailored resume, low scores, portal jobs, chat, status
  followups.spec.ts    reminders, drafting, limits, account and job switches
  jobs.spec.ts         search, filters, sorting, pagination, URL state
  profile.spec.ts      PDF and Word upload, preview, validation, settings
  security.spec.ts     401s, cross-user isolation, session cookie, XSS
  interview.spec.ts    interview questions per job, Interview prep page, practice mode
  responsive.spec.ts   phone layout
```

## Design choices

- **Page Object Model:** tests read as user actions, and a UI change means editing one file.
- **Fresh user per test:** no shared state, so tests run in parallel in any order.
- **Set up through the API, assert through the UI:** only the flow under test uses slow UI steps.
- **Stub at the service boundary, not the network:** real code runs, right up to the outside service.
- **No secrets in code:** credentials and keys come from `.env` / CI secrets, never from the repository.
- **Test helpers outside the product:** `/api/__test__` exists only in `test_server.py` and never ships.
- **Auto-waiting assertions, no fixed sleeps:** `expect(...)` and `expect.poll` retry until true or timeout.
- **Failure evidence:** screenshots and traces are kept for failed tests. Open with `pnpm exec playwright show-trace <trace.zip>`.

## What is not covered here

The real Google consent screen, real Gmail delivery, real AI output quality, and the Vercel-to-ngrok path. These need
manual checks; see the test cases document.
