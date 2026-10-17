// 服务端 jar 定位 / 下载缓存（PaperMC v2 API：paper / folia 等通用）。
import { existsSync, statSync, mkdirSync, createWriteStream, readdirSync, renameSync, rmSync } from 'node:fs';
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

/**
 * 服务端 jar 下载的**停滞**上限：socket 连续无数据即失败（不是总时长上限——大 jar 正常下载
 * 可能持续很久，实测 45–50MB 在本机就要约 60s）。
 *
 * <p>取值宽松（5 分钟无任何字节才算挂死）：写盘背压会让 socket 短暂空闲，阈值太紧会把
 * "慢"误判成"挂死"，而报出来的还是底层 `aborted`，看起来像网络错误、极难排查。
 * 目的只是避免**无限**卡死（此前完全没有超时）。
 */
const DOWNLOAD_STALL_TIMEOUT_MS = 300_000;

/** 服务端 jar 下载：写入 `<dest>.part` 并原子改名——失败/截断绝不留下可被复用的半成品。 */
function download(url, dest, redirects = 5) {
  return new Promise((resolve, reject) => {
    if (redirects < 0) { reject(new Error(`too many redirects: ${url}`)); return; }
    const tmp = dest + '.part';
    const cleanupTmp = () => { try { rmSync(tmp, { force: true }); } catch { /* ignore */ } };

    const req = https.get(url, { headers: { 'user-agent': 'yeow-tests' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        download(res.headers.location, dest, redirects - 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode} for ${url}`));
        return;
      }
      const declared = Number(res.headers['content-length'] || 0);
      let received = 0;
      const file = createWriteStream(tmp);
      let settled = false;
      const fail = (e) => {
        if (settled) return;
        settled = true;
        try { file.destroy(); } catch { /* ignore */ }
        cleanupTmp();
        reject(e);
      };
      // 响应流错误此前无人监听 → Promise 永不 settle（整个测试挂死）
      res.on('error', fail);
      file.on('error', fail);
      res.on('data', (c) => { received += c.length; });
      res.pipe(file);
      file.on('finish', () => {
        if (settled) return;
        settled = true;
        file.close(() => {
          // 截断检测：拿到半截文件却当成有效缓存，会让下次运行以"服务端起不来"的
          // 晦涩形式失败（且缓存阈值还会放行 >1MB 的半成品）。
          if (declared > 0 && received !== declared) {
            cleanupTmp();
            reject(new Error(`truncated download (${received}/${declared} bytes): ${url}`));
            return;
          }
          try { renameSync(tmp, dest); } catch (e) { cleanupTmp(); reject(e); return; }
          resolve();
        });
      });
    });
    req.on('error', reject);
    // 停滞超时（socket 无活动即失败）：此前无任何超时，网络挂住会让整个运行永久卡死
    // （套件在 adapter.start 之前尚未武装 `--timeout`，见 suite.mjs）。
    req.setTimeout(DOWNLOAD_STALL_TIMEOUT_MS, () => {
      req.destroy(new Error(`download stalled for ${DOWNLOAD_STALL_TIMEOUT_MS}ms: ${url}`));
    });
  });
}

/**
 * 向 Fill API 取 builds 列表：带 `AbortSignal` 超时与重试。
 * 此前是一次裸 `fetch(...).then(r => r.json())`——不校验 `r.ok`、无超时、无重试，
 * 一次网络抖动就让整轮测试以 `fetch failed` 中止（实测遇到 IPv6 连接超时）。
 */
async function fetchBuilds(api) {
  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(api, {
        headers: { 'user-agent': 'yeow-tests' },
        signal: AbortSignal.timeout(20_000),
      });
      if (r.status === 404) return [];           // 明确无此版本
      if (!r.ok) throw new Error(`HTTP ${r.status} from ${api}`);
      const body = await r.json();
      return Array.isArray(body) ? body : [];
    } catch (e) {
      lastErr = e;
      if (attempt < 3) await new Promise((res) => setTimeout(res, 1000 * attempt));
    }
  }
  throw new Error(`failed to list builds after 3 attempts (${api}): ${lastErr?.message ?? lastErr}`);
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
  const builds = await fetchBuilds(api);
  if (builds.length === 0) throw new Error(`no ${project} builds for ${version}`);
  const latest = builds.reduce((a, b) => (Number(b.id) > Number(a.id) ? b : a), builds[0]);
  const dl = latest.downloads?.['server:default'] || Object.values(latest.downloads || {})[0];
  if (!dl || !dl.url) throw new Error(`no downloadable artifact for ${project} ${version} build ${latest.id}`);
  const name = dl.name || `${project}-${version}-${latest.id}.jar`;
  const dest = join(cacheDir, name);
  if (existsSync(dest) && statSync(dest).size > 1_000_000) return dest;
  await download(dl.url, dest);
  return dest;
}
