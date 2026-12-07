/**
 * 命令行执行 Excel 配表转换，等价于 Creator 菜单
 * 「扩展 → Oops Framework Excel To Json」。
 *
 * 用法：npm run table:sync
 * 前置：extensions/oops-plugin-excel-to-json 已安装（npm install 过）。
 */
const fs = require("fs");
const path = require("path");

const projectRoot = path.resolve(__dirname, "..");
const pluginRoot = path.join(projectRoot, "extensions", "oops-plugin-excel-to-json");
const profilePath = path.join(
    projectRoot,
    "settings",
    "v2",
    "extensions",
    "oops-plugin-excel-to-json.json"
);

if (!fs.existsSync(pluginRoot)) {
    console.error(
        `[table:sync] 找不到配表插件：${pluginRoot}\n` +
            "请先安装 oops-plugin-excel-to-json 并执行 npm install。"
    );
    process.exit(1);
}
if (!fs.existsSync(profilePath)) {
    console.error(`[table:sync] 找不到配表路径配置：${profilePath}`);
    process.exit(1);
}

const config = JSON.parse(fs.readFileSync(profilePath, "utf8"));
global.Editor = {
    Profile: {
        getProject: async () => config,
    },
};

const main = require(path.join(pluginRoot, "dist", "main.js"));
main.methods
    .excelToJson()
    .then(() => console.log("[table:sync] done"))
    .catch((err) => {
        console.error("[table:sync] failed", err);
        process.exitCode = 1;
    });
