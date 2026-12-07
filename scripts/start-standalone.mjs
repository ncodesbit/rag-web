// Runs the production build the way the Docker image does: the standalone server plus
// its static assets. (`next start` does not support `output: "standalone"`.)
import { spawn } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const standalone = `${root}.next/standalone`;

if (!existsSync(`${standalone}/server.js`)) {
  console.error("No standalone build found. Run `pnpm build` first.");
  process.exit(1);
}

cpSync(`${root}.next/static`, `${standalone}/.next/static`, { recursive: true });
if (existsSync(`${root}public`)) {
  cpSync(`${root}public`, `${standalone}/public`, { recursive: true });
}

const child = spawn(process.execPath, [`${standalone}/server.js`], {
  stdio: "inherit",
  env: {
    ...process.env,
    // Local default; the Docker image binds 0.0.0.0 explicitly.
    HOSTNAME: process.env.BIND_HOST ?? "127.0.0.1",
    PORT: process.env.PORT ?? "3000",
  },
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
