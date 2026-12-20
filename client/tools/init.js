// 只依赖 Node 内置模块，首次拉取项目时也能运行。
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { tablePaths } = require("./table-paths");

const root = path.resolve(__dirname, "..");
const plugins = require("./plugins.json");
const readJson = file => JSON.parse(fs.readFileSync(file, "utf8"));
const log = message => console.log(`[init] ${message}`);

function git(cwd, ...args) {
    return execFileSync("git", args, {
        cwd, encoding: "utf8", timeout: 120_000, windowsHide: true,
        // 手工安装的插件可能没有 .git，禁止 git apply 误用外层游戏仓库。
        env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(cwd), GIT_TERMINAL_PROMPT: "0" },
        stdio: ["ignore", "pipe", "pipe"],
    }).trim();
}

function npm(cwd, ...args) {
    const options = { cwd, stdio: "inherit" };
    if (process.env.npm_execpath) {
        execFileSync(process.execPath, [process.env.npm_execpath, ...args], options);
    } else if (process.platform === "win32") {
        execFileSync("cmd.exe", ["/d", "/c", "npm.cmd", ...args], options);
    } else {
        execFileSync("npm", args, options);
    }
}

function dependenciesReady(dir) {
    const lock = readJson(path.join(dir, "package-lock.json"));
    return Object.entries(lock.packages).every(([folder, spec]) => {
        if (!folder || spec.optional) return true;
        const file = path.join(dir, folder, "package.json");
        return fs.existsSync(file) && readJson(file).version === spec.version;
    });
}

function installDependencies(dir) {
    if (!dependenciesReady(dir)) {
        log(`安装 ${path.basename(dir)} 依赖`);
        npm(dir, "ci", "--include=dev", "--ignore-scripts", "--no-audit", "--no-fund");
    }
}

function checkProject() {
    const game = readJson(path.join(root, "assets/bundle/game.meta")).userData;
    const settings = readJson(path.join(root, "assets/resources/config.json"));
    if (!game?.isBundle || game.bundleName !== "game" || !settings.config?.[settings.type]) {
        throw new Error("请检查 game 资源包和 assets/resources/config.json 的当前环境配置");
    }
    for (const dir of Object.values(tablePaths().outputs)) fs.mkdirSync(dir, { recursive: true });
}

function checkout(dir, stage, plugin) {
    git(dir, "init", "--quiet");
    for (const [index, url] of plugin.repositories.entries()) {
        try {
            log(`获取 ${url} @ ${plugin.commit.slice(0, 8)}`);
            git(dir, "-c", "credential.interactive=false", "fetch", "--depth=1", "--no-tags", url, plugin.commit);
            if (git(dir, "rev-parse", "FETCH_HEAD") === plugin.commit) break;
            throw new Error("远端返回的提交与清单不一致");
        } catch (error) {
            console.warn(error.message);
            if (index === plugin.repositories.length - 1) throw new Error("所有插件源均不可用，请检查网络和插件清单");
        }
    }
    // 只导出源码和发行文件，排除上游 Excel 仓库自带的依赖和编译缓存。
    fs.mkdirSync(stage);
    git(dir, "--work-tree=" + stage, "-c", "core.autocrlf=false", "checkout", "--quiet",
        plugin.commit, "--", ".", ":(exclude)node_modules", ":(exclude)tsconfig.tsbuildinfo");
    fs.writeFileSync(path.join(stage, ".oops-commit"), plugin.commit + "\n");
}

function patchApplied(dir, patch, legacy) {
    try {
        // 旧的手工安装用 npm 重写过锁文件的许可证字段。
        const options = legacy ? ["--exclude=package-lock.json"] : [];
        git(dir, "apply", "--check", "--reverse", "--ignore-space-change", ...options, patch);
        return true;
    } catch {
        return false;
    }
}

function checkInstallation(dir, plugin, patch) {
    if (readJson(path.join(dir, "package.json")).name !== plugin.packageName) throw new Error("插件名称不匹配");
    const stamp = path.join(dir, ".oops-commit");
    const clone = fs.existsSync(path.join(dir, ".git"));
    const legacy = !clone && !fs.existsSync(stamp);
    if (legacy) {
        const record = path.join(dir, "LOCAL-INSTALL.md");
        if (!fs.existsSync(record) || !fs.readFileSync(record, "utf8").includes(plugin.commit)) {
            throw new Error("缺少与清单匹配的安装记录");
        }
    } else {
        const commit = clone ? git(dir, "rev-parse", "HEAD") : fs.readFileSync(stamp, "utf8").trim();
        if (commit !== plugin.commit) throw new Error("安装版本与清单不一致");
    }
    const entry = plugin.entry ?? "dist/main.js";
    if (!fs.statSync(path.join(dir, entry)).isFile()) throw new Error(`插件入口必须是文件：${entry}`);
    for (const [artifact, marker] of Object.entries(plugin.artifacts || {})) {
        if (!fs.readFileSync(path.join(dir, artifact), "utf8").includes(marker)) {
            throw new Error(`${artifact} 与清单版本不一致`);
        }
    }
    if (!dependenciesReady(dir)) throw new Error("插件依赖不完整");
    if (!patch || patchApplied(dir, patch, legacy)) return;

    // 兼容旧框架安装。只有两个入口都与固定提交完全一致时才应用补丁。
    if (clone && plugin.packageName === "oops-framework" &&
        !git(dir, "status", "--porcelain", "--", "src/main.ts", "dist/main.js")) {
        git(dir, "apply", "--ignore-space-change", patch);
        if (patchApplied(dir, patch, false)) return;
    }
    throw new Error("兼容补丁不匹配");
}

function installPlugin(name, plugin, update) {
    if (!/^oops-plugin-[a-z0-9-]+$/.test(name) || !/^[0-9a-f]{40}$/.test(plugin.commit) ||
        !plugin.repositories?.length) throw new Error(`插件清单无效：${name}`);
    const dest = path.join(root, "extensions", name);
    const patch = plugin.patch && path.join(__dirname, "patches", plugin.patch);
    if (patch) fs.accessSync(patch);
    const exists = fs.existsSync(dest);
    if (exists) {
        try {
            checkInstallation(dest, plugin, patch);
            log(`${name} @ ${plugin.commit.slice(0, 8)} 已就绪`);
            return;
        } catch (error) {
            if (!update) throw new Error(`${name} 校验失败：${error.message}。已保留原目录。关闭 Creator 后运行 npm run plugins:update 可备份并重装。`);
            log(`准备修复 ${name}（${error.message}）`);
        }
    }

    const build = path.join(root, "build");
    fs.mkdirSync(build, { recursive: true });
    const temp = fs.mkdtempSync(path.join(build, "init-"));
    const stage = path.join(temp, name);
    try {
        checkout(temp, stage, plugin);
        if (patch) git(stage, "apply", "--ignore-space-change", patch);
        installDependencies(stage);
        if (plugin.build) npm(stage, "run", "build", "--ignore-scripts");
        checkInstallation(stage, plugin, patch);

        fs.mkdirSync(path.dirname(dest), { recursive: true });
        let backup;
        if (exists) {
            const backups = path.join(root, ".oops-backups");
            fs.mkdirSync(backups, { recursive: true });
            backup = path.join(backups, `${name}-${Date.now()}`);
            fs.renameSync(dest, backup);
            log(`旧版保存在 ${backup}`);
        }
        try {
            fs.renameSync(stage, dest);
        } catch (error) {
            if (backup) fs.renameSync(backup, dest);
            throw error;
        }
        log(`${name} 安装完成`);
    } finally {
        fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
    }
}

try {
    if (Number(process.versions.node.split(".")[0]) < 24) throw new Error("请安装 Node.js 24 或更高版本");
    const version = git(root, "--version");
    log(`Node.js ${process.version} / ${version}`);
    checkProject();
    installDependencies(root);
    for (const [name, plugin] of Object.entries(plugins)) {
        installPlugin(name, plugin, process.argv.includes("--update"));
    }
    log("客户端环境已就绪，可以用 Cocos Creator 打开 client。未执行导表。");
} catch (error) {
    console.error("[init]", error.code === "ENOENT" && error.path === "git"
        ? "未找到 Git，请安装并加入 PATH。" : error.message);
    process.exitCode = 1;
}
