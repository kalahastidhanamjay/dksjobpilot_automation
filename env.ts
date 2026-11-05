// Loads test settings and credentials from .env (git-ignored). See .env.example for the full list.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), ".env");
if (fs.existsSync(file)) process.loadEnvFile(file); // values already set in the shell (e.g. CI secrets) win

/** A required value: stops the run with a clear message when it's missing. */
export function env(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set. Copy .env.example to .env and fill it in (or set it in CI secrets).`);
  return value;
}

/** An optional value with a non-secret default. */
export function envOr(name: string, fallback: string): string {
  return process.env[name]?.trim() || fallback;
}
