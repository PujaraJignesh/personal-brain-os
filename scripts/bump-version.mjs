import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const arg = process.argv[2];
const indexPath = path.join(ROOT, "index.html");
const appPath = path.join(ROOT, "app.js");
const swPath = path.join(ROOT, "sw.js");

const indexSrc = fs.readFileSync(indexPath, "utf8");
const curMatch = indexSrc.match(/\.\/app\.js\?v=(\d+)/);
if (!curMatch) throw new Error("Could not detect current ?v=N in index.html");
const curVer = Number(curMatch[1]);
const nextVer = arg ? Number(arg) : curVer + 1;
if (!Number.isInteger(nextVer) || nextVer < 1) {
  throw new Error(`Invalid version number: ${arg}`);
}

const nextIndex = indexSrc
  .replace(/\.\/styles\.css\?v=\d+/g, `./styles.css?v=${nextVer}`)
  .replace(/\.\/app\.js\?v=\d+/g, `./app.js?v=${nextVer}`);

const appSrc = fs.readFileSync(appPath, "utf8");
const nextApp = appSrc
  .replace(/(\.\/(?:adapters|domain)\/[a-z_]+\.js)\?v=\d+/g, `$1?v=${nextVer}`);

const swSrc = fs.readFileSync(swPath, "utf8");
const nextSw = swSrc.replace(/const CACHE_VERSION = "v\d+";/, `const CACHE_VERSION = "v${nextVer}";`);

fs.writeFileSync(indexPath, nextIndex, "utf8");
fs.writeFileSync(appPath, nextApp, "utf8");
fs.writeFileSync(swPath, nextSw, "utf8");
console.log(`Bumped version: v${curVer} -> v${nextVer} (index.html, app.js, sw.js)`);
