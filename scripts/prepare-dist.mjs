import fs from "node:fs";
import path from "node:path";

/**
 * 发布环境的产物就位（0.6.0 修发布平台「产物不更新」问题）
 *
 * 背景：托管平台重新发布时复用同一个沙箱，且上传会把标准输出目录当成缓存跳过，
 * 于是 package.json 的 `next start` 读到的永远是第一次构建那份旧产物
 * （页脚版本号是唯一信号）。同时平台**忽略 deploy 时传的 startCmd**，
 * 只跑 package.json 的 `scripts.start`。所以修复必须落在 start 脚本内部。
 *
 * 做法：构建产物放在一个每次发版都换名字的非标准目录（.next-060 / .next-070 …），
 * 它在上传时不会被当成构建缓存；把目录名写进 dist-current.txt。
 * 这里启动时把它软链到 .next-live，让 `next start` 读到正确的一份。
 *
 * 找不到目标目录时什么都不做，保留现有 .next-live —— 宁可仍是旧版本，
 * 也不能让站点因为一次误配置直接起不来。
 */

const root = process.cwd();
const marker = path.join(root, "dist-current.txt");
const live = path.join(root, ".next-live");
const log = path.join(root, "public", "probe-prepare.log");

let dir = "";
try {
  dir = fs.readFileSync(marker, "utf8").trim();
} catch {
  dir = "";
}

const lines = [`marker=${dir || "(empty)"}`, `cwd=${root}`];

if (dir && /^\.next-[A-Za-z0-9_-]+$/.test(dir)) {
  const src = path.join(root, dir);
  if (fs.existsSync(path.join(src, "BUILD_ID"))) {
    try {
      if (fs.existsSync(live) || fs.lstatSync(live, { throwIfNoEntry: false })) {
        fs.rmSync(live, { recursive: true, force: true });
      }
      fs.symlinkSync(dir, live, "dir");
      lines.push("linked=ok");
    } catch (e) {
      lines.push(`link_failed=${e instanceof Error ? e.message : String(e)}`);
    }
  } else {
    lines.push(`missing_build=${dir}`);
  }
}

try {
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.writeFileSync(log, lines.join("\n") + "\n");
} catch {
  // 日志写不出来不影响启动
}
