#!/usr/bin/env node
// Yeow NeoForge 多版本构建入口。
//
//   node build.mjs                 # 构建全部版本
//   node build.mjs --mc=26.1       # 只构建一个 MC 行
//   node build.mjs --list          # 只列出版本与产物路径（不构建）
//
// 前置：core 已装进本地 m2（`cd yeow-runtime/jvm && mvn -q -DskipTests install`）。
// 环境：JDK 25（版本层 toolchain）、Gradle 9.x、首次构建需要网络/代理（见 README）。
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)));
/** 已纳入构建矩阵的 MC 行（新增版本时同步 settings.gradle，再在这里登记）。 */
const VERSIONS = ['26.1', '26.2', '26.3'];

const args = process.argv.slice(2);
const arg = (name, dflt = null) => {
    const hit = args.find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : dflt;
};

const only = arg('mc');
const listOnly = args.includes('--list');
const selected = only ? [only] : VERSIONS;

for (const mc of selected) {
    if (!VERSIONS.includes(mc)) {
        console.error(`unknown MC line: ${mc} (known: ${VERSIONS.join(', ')})`);
        process.exit(2);
    }
}

function jarPath(mc) {
    const libs = join(ROOT, 'versions', mc, 'build', 'libs');
    if (!existsSync(libs)) return null;
    const jars = readdirSync(libs).filter((n) => n.endsWith('.jar') && !n.endsWith('-sources.jar'));
    return jars.length ? join(libs, jars.sort().at(-1)) : null;
}

if (listOnly) {
    for (const mc of selected) console.log(`${mc}\t${jarPath(mc) ?? '(not built)'}`);
    process.exit(0);
}

let failed = 0;
for (const mc of selected) {
    console.log(`\n=== build ${mc} ===`);
    const r = spawnSync('gradle', [
        '-p', ROOT, `:versions:${mc}:build`, '--no-daemon', '--console=plain',
    ], { stdio: 'inherit', shell: process.platform === 'win32', env: process.env });
    if (r.status !== 0) {
        failed = r.status ?? 1;
        console.error(`build failed: ${mc} (exit ${failed})`);
    }
}

console.log('\n=== artifacts ===');
for (const mc of selected) console.log(`${mc}\t${jarPath(mc) ?? '(missing)'}`);
process.exit(failed);
