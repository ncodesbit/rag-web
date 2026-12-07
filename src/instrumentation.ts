/**
 * Runs once when the Next.js server boots. Validating the environment here makes a
 * misconfigured deployment fail at startup with a readable message, not on first use.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { getServerEnv } = await import("./lib/server/env");
  getServerEnv();
}
