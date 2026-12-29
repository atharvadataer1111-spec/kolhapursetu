// Points the app at this laptop's current Wi-Fi address.
// Usage (from mobile/):  npm run set-ip            -> auto-detect
//                        npm run set-ip -- 192.168.1.50   -> use a specific address
// Rewrites only the SITE_URL line in src/config/site.ts and keeps its port.
import { networkInterfaces } from "node:os";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const configPath = fileURLToPath(new URL("../src/config/site.ts", import.meta.url));
const source = readFileSync(configPath, "utf8");
const line = /export const SITE_URL = "http:\/\/([^:/"]+):(\d+)\/";/;
const current = line.exec(source);
if (!current) {
  console.error(`Could not find the SITE_URL line in ${configPath}`);
  process.exit(1);
}

const isPrivate = (ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
const candidates = Object.entries(networkInterfaces())
  .flatMap(([name, addrs]) => (addrs ?? []).map((a) => ({ name, ...a })))
  .filter((a) => a.family === "IPv4" && !a.internal && isPrivate(a.address))
  // Prefer the Wi-Fi adapter over virtual/VPN/Ethernet adapters.
  .sort((a, b) => Number(/wi-?fi|wlan|wireless/i.test(b.name)) - Number(/wi-?fi|wlan|wireless/i.test(a.name)));

const requested = process.argv[2];
const ip = requested ?? candidates[0]?.address;
if (!ip || !isPrivate(ip)) {
  console.error("No private Wi-Fi IPv4 address found. Pass one explicitly: npm run set-ip -- 192.168.x.x");
  process.exit(1);
}

const port = current[2];
const url = `http://${ip}:${port}/`;
writeFileSync(configPath, source.replace(line, `export const SITE_URL = "${url}";`));
console.log(`SITE_URL -> ${url}`);
if (!requested && candidates.length > 1) {
  console.log("Other addresses on this machine:", candidates.slice(1).map((c) => `${c.address} (${c.name})`).join(", "));
}
