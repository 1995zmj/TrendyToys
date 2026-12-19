const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const out = path.join(root, "dist", "game-api");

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

const nodeModules = path.join(root, "node_modules");
if (fs.existsSync(nodeModules)) {
  fs.cpSync(nodeModules, path.join(out, "node_modules"), { recursive: true });
}

console.log(`Built HTTP function folder: ${out}`);
