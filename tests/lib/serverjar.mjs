// 服务端 jar 定位 / 下载缓存（PaperMC v2 API：paper / folia 等通用）。
import { existsSync, statSync, mkdirSync, createWriteStream, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import https from 'node:https';

/**
 * 等待本地构建产物稳定（"正在写入"保护）。
 *
 * 背景：harness 解析运行时 jar 的顺序是 `--runtime` → `$YEOW_RUNTIME_JAR` → **本地 target/*.jar** → assets。
 * 若测试恰好在 `mvn` 重建该 jar 的过程中启动，就会读到**半成品**并产生**幽灵失败**
 * （本会话多次因此误判为"实体回归"）。
 *
 * 规则：仅对 `…/target/*.jar` 生效；若两次间隔 `intervalMs` 的 stat（size + mtime）不一致，或 mtime
 * 距现在 < `minAgeMs`，视为"可能正在写入" → 每秒重试，总上限 `maxWaitMs`；仍不稳定时回退 `fallback`
 * （模板 assets）并**显式告警**；无回退则告警后继续使用（绝不静默）。
 *
 * @param {string} path
 * @param {{fallback?: string|null, log?: ((s:string)=>void)|null, label?: string,
 *           minAgeMs?: number, maxWaitMs?: number, intervalMs?: number}} [o]
 * @returns {Promise<string>}
 */
export async function awaitStableJar(path, o = {}) {
  const { fallback = null, log = null, label = 'jar', minAgeMs = 60_000, maxWaitMs = 30_000, intervalMs = 1_000 } = o;
  const warn = (m) => { if (typeof log === 'function') log(`[e2e] ⚠ ${m}`); };
  if (!/[\\/]target[\\/][^\\/]+\.jar$/.test(path)) return path; // 非本地构建产物：不干预
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const statOf = (p) => { try { const s = statSync(p); return { size: s.size, mtimeMs: s.mtimeMs }; } catch { return null; } };
  const deadline = Date.now() + maxWaitMs;
  let warned = false;
  for (;;) {
    const a = statOf(path);
    if (!a) return fallback && existsSync(fallback) ? fallback : path; // 文件消失（重建中）：优先回退
    await sleep(intervalMs);
    const b = statOf(path);
    const stable = !!b && b.size === a.size && b.mtimeMs === a.mtimeMs;
    const oldEnough = !!b && Date.now() - b.mtimeMs >= minAgeMs;
    if (stable && oldEnough) return path;
    if (Date.now() >= deadline) {
      if (fallback && existsSync(fallback) && resolve(fallback) !== resolve(path)) {
        warn(`${label} 可能仍在写入（${path}）→ 回退使用模板 assets：${fallback}`);
        return fallback;
      }
      warn(`${label} 可能仍在写入（${path}），且无可用回退；继续使用它（可能是半成品）`);
      return path;
    }
    if (!warned) { warn(`${label} 看起来正在被重建（${path}），等待其稳定…`); warned = true; }
  }
}

/** 版本匹配：文件名须含 `-<version>-` 或 `-<version>.`（否则会拿错版本的 jar 去跑）。 */
export function jarMatchesVersion(name, version) {
  if (!version) return true;
  const v = String(version).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('-' + v + '[-.]').test(name);
}

function findJarIn(dir, regex, version) {
  if (!existsSync(dir)) return null;
  for (const n of readdirSync(dir)) {
    if (regex.test(n) && jarMatchesVersion(n, version) && statSync(join(dir, n)).size > 1_000_000) return join(dir, n);
  }
  return null;
}

/**
 * 定位服务端 jar：显式路径 → 环境变量 → 已知本地缓存（`test/test/.yeow/dev/cache`）。
 * @param {{explicit?:string, env?:string, root:string, regex:RegExp}} o
 * @returns {string|null}
 */
export function locateServerJar({ explicit, env, root, regex, version }) {
  const files = [explicit, env ? process.env[env] : null].filter(Boolean);
  for (const f of files) {
    if (existsSync(f) && f.endsWith('.jar') && statSync(f).size > 1_000_000) return f;
  }
  // 缓存必须以**目标版本**过滤：此前不校验版本，导致 1.18.2 之类的矩阵行实际启动了缓存里的
  // 其它版本（结论失真）。找不到目标版本就交给调用方按版本下载。
  for (const dir of [join(root, 'test', 'test', '.yeow', 'dev', 'cache')]) {
    const f = findJarIn(dir, regex, version);
    if (f) return f;
  }
  return null;
}

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const f = createWriteStream(dest);
    https.get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        f.close();
        download(res.headers.location, dest).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) { f.close(); reject(new Error(`HTTP ${res.statusCode}`)); return; }
      res.pipe(f);
      f.on('finish', () => { f.close(); resolve(); });
    }).on('error', (e) => { f.close(); reject(e); });
  });
}

/**
 * 确保有服务端 jar：定位不到时从 PaperMC API 下载到 cacheDir（`<project>-<version>-<build>.jar`）。
 * @param {{project:string, explicit?:string, env?:string, root:string, version?:string, cacheDir:string, regex:RegExp}} o
 * @returns {Promise<string>}
 */
export async function ensureServerJar({ project, explicit, env, root, version = '1.21.4', cacheDir, regex }) {
  const located = locateServerJar({ explicit, env, root, regex, version });
  if (located) return located;
  mkdirSync(cacheDir, { recursive: true });
  // PaperMC "Fill" API v3（v2 已 sunset）：builds 数组按 id 降序，取最大 id 的 server:default。
  const api = `https://fill.papermc.io/v3/projects/${project}/versions/${version}/builds`;
  const builds = await fetch(api).then((r) => r.json());
  if (!Array.isArray(builds) || builds.length === 0) throw new Error(`no ${project} builds for ${version}`);
  const latest = builds.reduce((a, b) => (Number(b.id) > Number(a.id) ? b : a), builds[0]);
  const dl = latest.downloads?.['server:default'] || Object.values(latest.downloads || {})[0];
  if (!dl || !dl.url) throw new Error(`no downloadable artifact for ${project} ${version} build ${latest.id}`);
  const name = dl.name || `${project}-${version}-${latest.id}.jar`;
  const dest = join(cacheDir, name);
  if (existsSync(dest) && statSync(dest).size > 1_000_000) return dest;
  await download(dl.url, dest);
  return dest;
}
