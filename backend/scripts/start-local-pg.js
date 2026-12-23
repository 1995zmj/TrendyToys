// Opt in to the project's private PostgreSQL cluster. Never control a system service.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

function startLocalPg(env, { run = spawnSync, read = fs.readFileSync } = {}) {
  if (env.LOCAL_PG_MANAGED !== "true") return;
  if (env.NODE_ENV !== "development" || env.DB_DRIVER !== "postgres" ||
      env.DB_HOST !== "127.0.0.1" || env.LISTEN_HOST !== "127.0.0.1") {
    throw new Error("LOCAL_PG_MANAGED 仅适用于 development、postgres 和 127.0.0.1 回环地址");
  }
  const port = env.DB_PORT || "5432";
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) throw new Error("DB_PORT 无效");
  const base = path.resolve(__dirname, "../.local");
  const data = path.join(base, "data");
  const ctl = path.join(base, "pgsql", "bin", process.platform === "win32" ? "pg_ctl.exe" : "pg_ctl");
  function control(...args) {
    const result = run(ctl, ["-D", data, ...args], { stdio: "ignore", windowsHide: true });
    if (result.error) throw new Error("无法运行 .local/pgsql/bin/pg_ctl，请检查本机 PostgreSQL 安装");
    return result.status;
  }

  const status = control("status");
  if (status === 3) {
    const log = path.join(base, "postgres.log");
    if (control("-l", log, "-o", `-h 127.0.0.1 -p ${port}`, "-w", "start") !== 0) {
      throw new Error("本机 PostgreSQL 启动失败，请检查端口和 .local/postgres.log");
    }
  } else if (status !== 0) {
    throw new Error("无法确认本机 PostgreSQL 状态，请检查 .local/data 是否已初始化");
  }
  const pid = read(path.join(data, "postmaster.pid"), "utf8").split(/\r?\n/);
  if (pid[3] !== port || pid[5] !== "127.0.0.1") {
    throw new Error("本机 PostgreSQL 的监听地址或端口与开发配置不符");
  }
  console.log(`[dev] PostgreSQL 已在 127.0.0.1:${port} 运行`);
}

if (require.main === module) {
  try {
    startLocalPg(process.env);
  } catch (error) {
    console.error("[dev]", error.message);
    process.exitCode = 1;
  }
}

module.exports = { startLocalPg };
