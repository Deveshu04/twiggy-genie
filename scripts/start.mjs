import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const envFile = resolve(root, ".env");
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const webDir = resolve(root, "apps/web");
const next = createRequire(resolve(webDir, "package.json")).resolve("next/dist/bin/next");
const apiPort = process.env.API_PORT || "3001";
const webPort = process.env.PORT || "3000";

const children = [
  spawn(process.execPath, ["dist/index.js"], {
    cwd: resolve(root, "apps/server"),
    stdio: "inherit",
    env: { ...process.env, API_PORT: apiPort }
  }),
  spawn(process.execPath, [next, "start", "-p", webPort], {
    cwd: webDir,
    stdio: "inherit",
    env: { ...process.env, API_INTERNAL_URL: `http://127.0.0.1:${apiPort}` }
  })
];

const stop = (code) => {
  process.exitCode = code;
  children.forEach((child) => child.kill());
};

children.forEach((child) => child.on("exit", (code) => stop(code ?? 1)));
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
