// 新拉取的仓库还没有 node_modules，这里只用 Node.js 内置模块。
const fs = require("node:fs");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const options = { cwd: root, stdio: "inherit", windowsHide: true };

function dependenciesReady() {
  const { packages } = require("../package-lock.json");
  return Object.entries(packages).every(([dir, spec]) => {
    if (!dir || spec.optional) return true;
    try {
      const file = path.join(root, dir, "package.json");
      return JSON.parse(fs.readFileSync(file, "utf8")).version === spec.version;
    } catch {
      return false;
    }
  });
}

function installDependencies() {
  if (dependenciesReady()) return;
  console.log("[init] 按 package-lock.json 安装服务端依赖");
  const args = ["ci", "--ignore-scripts", "--no-audit", "--no-fund"];
  if (process.env.npm_execpath) {
    execFileSync(process.execPath, [process.env.npm_execpath, ...args], options);
  } else if (process.platform === "win32") {
    execFileSync("cmd.exe", ["/d", "/c", "npm.cmd", ...args], options);
  } else {
    execFileSync("npm", args, options);
  }
}

function prepareEnv() {
  const file = path.join(root, ".env");
  if (fs.existsSync(file)) {
    console.log("[init] 保留已有的 backend/.env");
    return;
  }
  const template = fs.readFileSync(path.join(root, ".env.example"), "utf8");
  const secret = /^GAME_JWT_SECRET=.*$/m;
  if (!secret.test(template)) throw new Error(".env.example 缺少 GAME_JWT_SECRET");
  const content = template.replace(secret, "GAME_JWT_SECRET=" + randomBytes(32).toString("hex"));
  fs.writeFileSync(file, content, { flag: "wx", mode: 0o600 });
  console.log("[init] 已创建 backend/.env 并生成本机签名密钥");
}

try {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 20 || (major === 20 && minor < 6)) {
    throw new Error("本地服务需要 Node.js 20.6 或更高版本，推荐安装 Node.js 24。");
  }
  installDependencies();
  prepareEnv();
  // 与 npm run dev 使用同一套环境变量加载规则。即使已有 PostgreSQL 配置也不连接数据库。
  execFileSync(process.execPath, ["--env-file=.env", "scripts/check-setup.js", "--skip-db"], options);
  if (process.env.npm_lifecycle_event !== "predev") {
    console.log("[init] 初始化完成。在仓库根目录执行 npm --prefix backend run dev 启动本地服务。");
  }
} catch (error) {
  console.error("[init] 初始化失败。", error.message);
  process.exitCode = 1;
}
