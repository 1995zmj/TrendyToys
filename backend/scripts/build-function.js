const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const out = path.join(root, "dist", "game-api");

// 配置有误时保留上一次构建，避免发布后才在首次建号时发现异常。
require("../src/lib/playerInit").loadInitialInventory();
require("../src/modules/wish/service");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const items = [
  "src",
  "scripts",
  "database",
  "package.json",
  "package-lock.json",
  "scf_bootstrap",
  ".env.example",
];

for (const item of items) {
  const source = path.join(root, item);
  if (fs.existsSync(source)) {
    fs.cpSync(source, path.join(out, item), { recursive: true });
  }
}

// Avoid a trailing carriage return in the interpreter and entry path on Windows builds.
const bootstrap = path.join(out, "scf_bootstrap");
fs.writeFileSync(bootstrap, fs.readFileSync(bootstrap, "utf8").replace(/\r\n/g, "\n"));
fs.chmodSync(bootstrap, 0o755);

const nodeModules = path.join(root, "node_modules");
if (fs.existsSync(nodeModules)) {
  fs.cpSync(nodeModules, path.join(out, "node_modules"), { recursive: true });
}

console.log(`Built HTTP function folder: ${out}`);
