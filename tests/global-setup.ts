/** Prepares the disposable test database and runs the production build against it on port 3100. */
import { execSync, spawn } from "node:child_process";
import { TEST_DB_URL, BASE_URL } from "./env";

export default async function setup() {
  if (!new URL(TEST_DB_URL).pathname.endsWith("_test")) throw new Error("Refusing to run: database name must end in _test");
  const env = { ...process.env, DATABASE_URL: TEST_DB_URL, DIRECT_URL: TEST_DB_URL, GOOGLE_CLIENT_ID: "test-client", GOOGLE_CLIENT_SECRET: "test-secret" };
  execSync("npx prisma migrate deploy && npx tsx prisma/seed.ts", { env, stdio: "pipe" });

  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", new URL(BASE_URL).port], {
    env: { ...env, NODE_ENV: "production" },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; ; i++) {
    const up = await fetch(`${BASE_URL}/api/health`).then((r) => r.ok).catch(() => false);
    if (up) break;
    if (i > 60 || server.exitCode !== null) {
      server.kill();
      throw new Error("Test server did not start. Run `npm run build` first.");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return () => void server.kill();
}
