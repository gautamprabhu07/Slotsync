// Local-only helper for a network with broken IPv6: runs a command with Neon URLs rewritten to IPv4.
// Usage: node --env-file=.env.neon scripts/neon-ipv4.cjs "<command>"
const dns = require("node:dns").promises;
const { spawnSync } = require("node:child_process");

(async () => {
  for (const key of ["DATABASE_URL", "DIRECT_URL"]) {
    const u = new URL(process.env[key]);
    const endpoint = u.hostname.split(".")[0].replace(/-pooler$/, "");
    const { address } = await dns.lookup(u.hostname, { family: 4 });
    u.hostname = address;
    u.searchParams.delete("channel_binding");
    u.searchParams.set("options", `endpoint=${endpoint}`);
    process.env[key] = u.toString();
  }
  process.exit(spawnSync(process.argv[2], { shell: true, stdio: "inherit" }).status ?? 1);
})();
