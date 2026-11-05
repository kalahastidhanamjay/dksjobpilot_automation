import { defineConfig, devices } from "@playwright/test";
import path from "node:path";
import { env, envOr } from "./env";

// Every setting and secret comes from .env (git-ignored) or the shell - see .env.example
const API_PORT = envOr("API_PORT", "8010");
const WEB_PORT = envOr("WEB_PORT", "5199");
const BACKEND_DIR = path.resolve(envOr("BACKEND_DIR", "../job-agent"));
const FRONTEND_DIR = path.resolve(envOr("FRONTEND_DIR", "../dksjobpilot-frontend"));
const PYTHON = envOr("BACKEND_PYTHON", path.join(BACKEND_DIR, ".venv", "Scripts", "python.exe"));

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  workers: 2,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 8_000 },
  forbidOnly: !!process.env.CI,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    channel: "chrome", // the installed Chrome; no browser download needed
    trace: "retain-on-failure", // a step-by-step replay of any failed test
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", testIgnore: /responsive\.spec/, use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone", testMatch: /responsive\.spec/, use: { ...devices["Pixel 7"], channel: "chrome" } },
  ],
  // Starts the real frontend and the real backend (with outside services stubbed) for the test run
  webServer: [
    {
      command: `"${PYTHON}" server/test_server.py`,
      url: `http://localhost:${API_PORT}/api/health`,
      env: {
        BACKEND_DIR, API_PORT, WEB_PORT,
        E2E_SECRET_KEY: env("E2E_SECRET_KEY"),
        E2E_ENCRYPTION_KEY: env("E2E_ENCRYPTION_KEY"),
      },
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: `pnpm exec vite --port ${WEB_PORT} --strictPort`,
      cwd: FRONTEND_DIR,
      url: `http://localhost:${WEB_PORT}/login`,
      env: { BACKEND_URL: `http://localhost:${API_PORT}` },
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
