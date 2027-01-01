import { existsSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, createWriteStream, statSync, watch, readdirSync, rmSync, renameSync, openSync, closeSync } from 'fs';
import { resolve, dirname, basename } from 'path';
import { spawn, execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { createInterface } from 'readline';
import https from 'https';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import { SourceMapConsumer } from 'source-map';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const DEVDIR = resolve(ROOT, '.yeow', 'dev');
const CACHE = resolve(DEVDIR, 'cache');
const SERVER = resolve(DEVDIR, 'server');
const WS_PORT = 17368;

const YES = process.argv.includes('-y') || process.env.CI === 'true';
const EULA = YES;
const START_CMD = process.argv.includes('--start');
const STOP_CMD = process.argv.includes('--stop');
const LIST_CMD = process.argv.includes('--list');
const LOG_CMD = process.argv.includes('--log');
const DAEMON = process.argv.includes('--_daemon');
const DEV_STATE = resolve(DEVDIR, 'run.json');
const DEV_LOG = resolve(DEVDIR, 'dev.log');

const cfg = JSON.parse(readFileSync(resolve(ROOT, 'yeow.config.json'), 'utf-8'));
const RUNTIME = resolve(ROOT, '.yeow', 'assets', 'yeow-runtime-0.9.1.jar');

// Dev server config (optional, from yeow.config.json)
const devCfg = cfg.dev || {};
const PAPER_VERSION = devCfg.paperVersion || '1.21.4';
const PAPER_URL = devCfg.paperJar || null;
// 开发服务器堆上限（yeow.config.json 的 dev.memory，默认 4G）。此前是写死的 -Xmx4G，
// 模板里声明了 memory 却没人读——配置项形同虚设。
const DEV_MEMORY = (devCfg.memory && String(devCfg.memory).trim()) || '4G';
// 最低 JDK 主版本（yeow.config.json 的 java；规范里定义为"宿主平台要求的 Java 版本"）。
const MIN_JAVA = Number(cfg.java) > 0 ? Number(cfg.java) : 21;

/**
 * 解析 java 可执行文件：优先 `$JAVA_HOME/bin/java`，否则 PATH。
 *
 * **排除 JBR**（Android Studio 自带的 JetBrains Runtime）：实测被静默采用后服务端 JVM 会
 * 直接崩溃（0xC0000409）。tests/lib/versions.mjs 出于同一原因排除它——两处口径保持一致。
 */
function resolveJavaBin() {
    const home = process.env.JAVA_HOME;
    if (home && !/jbr|android/i.test(home)) {
        const p = resolve(home, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
        if (existsSync(p)) return p;
    }
    return 'java';
}
const JAVA_BIN = resolveJavaBin();

// ── 后台模式状态与控制 ────────────────────────────────────────────
function isAlive(pid) {
    if (!pid) return false;
    try { process.kill(pid, 0); return true; } catch { return false; }
}

function readBackgroundState() {
    try { return JSON.parse(readFileSync(DEV_STATE, 'utf-8')); } catch { return null; }
}

function writeBackgroundState(state) {
    mkdirSync(DEVDIR, { recursive: true });
    writeFileSync(DEV_STATE, JSON.stringify(state, null, 2));
}

function removeBackgroundState() {
    try { rmSync(DEV_STATE, { force: true }); } catch { /* ignore */ }
}

async function startBackground() {
    if (!YES) {
        fail('后台启动需要 -y（自动接受 EULA）');
        process.exitCode = 1;
        return;
    }
    const old = readBackgroundState();
    if (old && isAlive(old.nodePid)) {
        fail(`后台开发服务器已在运行（node PID ${old.nodePid}）。先执行 npm run dev -- --stop`);
        process.exitCode = 1;
        return;
    }
    if (!existsSync(RUNTIME)) {
        fail(`Runtime JAR not found: ${RUNTIME}`);
        process.exitCode = 1;
        return;
    }
    mkdirSync(DEVDIR, { recursive: true });
    const fd = openSync(DEV_LOG, 'w');
    let child;
    try {
        child = spawn(process.execPath, [resolve(ROOT, '.yeow', 'dev-server.js'), '--_daemon', '-y'], {
            cwd: ROOT,
            detached: true,
            stdio: ['ignore', fd, fd],
            env: { ...process.env, YEOW_DEV_BACKGROUND: '1' },
            windowsHide: true,
        });
    } finally {
        closeSync(fd);
    }
    child.unref();
    writeBackgroundState({
        nodePid: child.pid,
        serverPid: null,
        port: cfg.dev?.port || 17367,
        logFile: DEV_LOG,
        startedAt: new Date().toISOString(),
        status: 'starting',
    });
    console.log(`Background dev server started (node PID ${child.pid})`);
    console.log(`Log: ${DEV_LOG}`);
    console.log('Use: npm run dev -- --list | --log | --stop');
}

async function stopBackground() {
    const state = readBackgroundState();
    if (!state) {
        console.log('No background dev server.');
        return;
    }
    const pids = [state.nodePid, state.serverPid].filter((pid) => isAlive(pid));
    for (const pid of pids) {
        try { process.kill(pid, 'SIGTERM'); } catch { /* ignore */ }
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
    for (const pid of pids) {
        if (!isAlive(pid)) continue;
        try { process.kill(pid, 'SIGKILL'); } catch { /* ignore */ }
    }
    removeBackgroundState();
    console.log('Background dev server stopped.');
}

function listBackground() {
    const state = readBackgroundState();
    if (!state) {
        console.log('No background dev server.');
        return;
    }
    const nodeAlive = isAlive(state.nodePid);
    const serverAlive = state.serverPid ? isAlive(state.serverPid) : false;
    if (!nodeAlive && !serverAlive) {
        removeBackgroundState();
        console.log('No background dev server.');
        return;
    }
    console.log(`node:   ${state.nodePid} (${nodeAlive ? 'running' : 'stopped'})`);
    console.log(`server: ${state.serverPid ?? 'starting'} (${serverAlive ? 'running' : 'stopped'})`);
    console.log(`port:   ${state.port}`);
    console.log(`log:    ${state.logFile}`);
    console.log(`started:${state.startedAt}`);
}

function showBackgroundLog() {
    if (!existsSync(DEV_LOG)) {
        console.log('No background dev log.');
        return;
    }
    process.stdout.write(readFileSync(DEV_LOG, 'utf-8'));
}

/**
 * 启动前校验 JDK 主版本 ≥ `yeow.config.json` 的 `java`：不满足时明确报错，
 * 而不是让 Paper 抛一段与 JDK 版本相关的晦涩异常（现象上很像"插件坏了"）。
 * 无法解析版本时只告警、不拦截。
 */
function checkJavaVersion() {
    let text = '';
    try {
        // `java -version` 输出到 stderr；用 shell 合并两路再解析（execSync 只回传 stdout）
        text = execSync(`"${JAVA_BIN}" -version 2>&1`, { stdio: 'pipe', windowsHide: true }).toString();
    } catch (e) {
        text = String(e.stdout || '') + String(e.stderr || '');
        if (!text.trim()) { warn(`无法执行 java（${JAVA_BIN}）：${e.message}`); return; }
    }
    const m = text.match(/version "?(\d+)[._]/);
    if (!m) { warn(`无法解析 java 版本（${JAVA_BIN}）——跳过 JDK 版本校验`); return; }
    const major = Number(m[1]);
    if (major < MIN_JAVA) {
        fail(`需要 JDK ${MIN_JAVA}+，当前 ${JAVA_BIN} 是 JDK ${major}`
            + `（yeow.config.json 的 java 字段；可用 JAVA_HOME 指向正确的 JDK）`);
        process.exit(1);
    }
    info(`Java ${major} (${JAVA_BIN})`);
}
let PAPER_PATH = null;
let PAPER_JAR = null;

if (PAPER_URL) {
  if (PAPER_URL.startsWith('http://') || PAPER_URL.startsWith('https://')) {
    PAPER_PATH = resolve(CACHE, basename(new URL(PAPER_URL).pathname));
    PAPER_JAR  = basename(new URL(PAPER_URL).pathname);
  } else {
    PAPER_PATH = PAPER_URL;
    PAPER_JAR  = basename(PAPER_URL);
  }
} else {
  PAPER_JAR  = `paper-${PAPER_VERSION}.jar`;
  PAPER_PATH = resolve(CACHE, PAPER_JAR);
}

// Config hash — detect changes and recreate dev server
const CONFIG_HASH_FILE = resolve(DEVDIR, '.config-hash');
function configHash() { return JSON.stringify({ paperUrl: PAPER_URL, paperVersion: PAPER_VERSION }); }

function checkConfigChanged() {
  if (!existsSync(CONFIG_HASH_FILE)) return true;
  try {
    return readFileSync(CONFIG_HASH_FILE, 'utf-8').trim() !== configHash();
  } catch { return true; }
}

function saveConfigHash() {
  mkdirSync(DEVDIR, { recursive: true });
  writeFileSync(CONFIG_HASH_FILE, configHash());
}

if (checkConfigChanged()) {
  if (existsSync(SERVER)) {
    console.log('  Paper config changed — recreating dev server...');
    rmSync(SERVER, { recursive: true, force: true });
  }
  saveConfigHash();
}

const c = { r: '\x1b[0m', b: '\x1b[1m', d: '\x1b[2m', g: '\x1b[32m', y: '\x1b[33m', B: '\x1b[34m', C: '\x1b[36m', R: '\x1b[31m', ok: '\x1b[32m✓\x1b[0m', fail: '\x1b[31m✗\x1b[0m', info: '\x1b[36mⓘ\x1b[0m', warn: '\x1b[33m⚠\x1b[0m' };
const log = (msg, color = '') => console.log(`${c.d}[${new Date().toLocaleTimeString()}]${c.r} ${color}${msg}${c.r}`);
const ok = msg => log(`${c.ok} ${msg}`, c.g);
const fail = msg => log(`${c.fail} ${msg}`, c.R);
const info = msg => log(`${c.info} ${msg}`, c.C);
const warn = msg => log(`${c.warn} ${msg}`, c.y);

let proc = null;
let wss = null;

// ── Graceful shutdown ────────────────────────────────────────────
let cleaning = false;
/** 由 cleanup() 置位：区分"我们主动停服"与"服务器自己崩了"（后者须以非零码结束）。 */
let stopping = false;
function cleanup() {
  if (cleaning) return;
  cleaning = true;
  stopping = true;
  if (DAEMON) removeBackgroundState();
  if (wss) { try { wss.close(); } catch {} }
  if (proc && !proc.killed) {
    try { proc.stdin.write('stop\n'); } catch {}
    const killer = setTimeout(() => { if (proc && !proc.killed) try { proc.kill('SIGKILL'); } catch {} }, 10000);
    proc.on('close', () => { clearTimeout(killer); process.exit(0); });
  } else {
    process.exit(0);
  }
}
process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
process.on('beforeExit', () => { if (proc && !proc.killed) try { proc.kill(); } catch {} });

// ── WebSocket Server ────────────────────────────────────────────
function startWebSocket() {
    const server = createServer();
    wss = new WebSocketServer({ server });
    wss.on('connection', (ws) => {
        info('Java runtime connected');
        ws.on('message', async (data) => {
            try {
                const msg = JSON.parse(data.toString());
                // js-error：未捕获异常 / logError 手动上报；js-warning：JS 侧用法告警（yeow-api 自动检测）
                if (msg.type === 'js-error' || msg.type === 'js-warning') {
                    await printFormattedReport(msg);
                }
            } catch (e) { warn('Error processing message: ' + (e?.message || e)); }
        });
        ws.on('close', () => info('Java runtime disconnected'));
    });
    server.listen(WS_PORT, () => {
        info(`WebSocket server on port ${WS_PORT}`);
    });
}

function broadcast(msg) {
    if (!wss) return;
    const data = JSON.stringify(msg);
    wss.clients.forEach((ws) => {
        if (ws.readyState === 1) ws.send(data);
    });
}

// ── Download ────────────────────────────────────────────────────
/**
 * 停滞上限（socket 连续无数据即失败，5 分钟）：此前没有任何超时，网络挂住会让
 * `npm run dev` 永久卡住。取值宽松是因为写盘背压会让 socket 短暂空闲——阈值太紧会把
 * "慢"（实测 50MB 需约 60s）误判成"挂死"，且报出的是底层 aborted，很难排查。
 */
const DOWNLOAD_STALL_TIMEOUT_MS = 300_000;

/**
 * 下载到 `<dest>.part` 后原子改名：失败/截断绝不留下可被当成有效缓存的半成品
 * （缓存判据是 size > 1MB，半成品可能刚好越过阈值 → 后续以"服务端起不来"的晦涩形式失败）。
 */
function download(url, dest) {
    return new Promise((resolve, reject) => {
        const tmp = dest + '.part';
        const cleanupTmp = () => { try { rmSync(tmp, { force: true }); } catch {} };
        const req = https.get(url, res => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                res.resume();
                download(res.headers.location, dest).then(resolve).catch(reject);
                return;
            }
            if (res.statusCode !== 200) {
                res.resume();
                reject(new Error(`HTTP ${res.statusCode} for ${url}`));
                return;
            }
            const total = parseInt(res.headers['content-length'], 10);
            let dl = 0;
            const f = createWriteStream(tmp);
            let settled = false;
            const fail = (e) => {
                if (settled) return;
                settled = true;
                try { f.destroy(); } catch {}
                cleanupTmp();
                reject(e);
            };
            res.on('error', fail);   // 响应流错误此前无人监听 → Promise 永不 settle
            f.on('error', fail);
            res.on('data', chunk => {
                dl += chunk.length;
                if (total && process.stdout.isTTY) process.stdout.write(`\r   ${c.B}Downloading...${c.r} ${(dl / 1024 / 1024).toFixed(1)}MB / ${(total / 1024 / 1024).toFixed(1)}MB`);
            });
            res.pipe(f);
            f.on('finish', () => {
                if (settled) return;
                settled = true;
                f.close(() => {
                    if (process.stdout.isTTY) process.stdout.write('\n');
                    if (total && dl !== total) { cleanupTmp(); reject(new Error(`truncated download (${dl}/${total} bytes)`)); return; }
                    try { renameSync(tmp, dest); } catch (e) { cleanupTmp(); reject(e); return; }
                    resolve();
                });
            });
        });
        req.on('error', reject);
        req.setTimeout(DOWNLOAD_STALL_TIMEOUT_MS, () => {
            req.destroy(new Error(`download stalled for ${DOWNLOAD_STALL_TIMEOUT_MS}ms: ${url}`));
        });
    });
}

async function ensurePaper() {
    if (PAPER_URL) {
        // User-specified URL or file path
        if (PAPER_URL.startsWith('http://') || PAPER_URL.startsWith('https://')) {
            if (existsSync(PAPER_PATH) && statSync(PAPER_PATH).size > 1_000_000) { ok('Paper found in cache'); return; }
            mkdirSync(CACHE, { recursive: true });
            info('Downloading Paper...');
            try { await download(PAPER_URL, PAPER_PATH); ok('Paper downloaded'); }
            catch (e) { fail('Download failed: ' + e.message); console.log('  Manually: ' + PAPER_PATH); process.exit(1); }
        } else {
            if (!existsSync(PAPER_PATH)) { fail(`Paper JAR not found: ${PAPER_PATH}`); process.exit(1); }
            ok('Paper found at specified path');
        }
    } else {
        if (existsSync(PAPER_PATH) && statSync(PAPER_PATH).size > 1_000_000) { ok('Paper found in cache'); return; }
        mkdirSync(CACHE, { recursive: true });
        info('Downloading Paper...');
        try {
            // PaperMC **Fill API v3**：v2（api.papermc.io/v2/...）已被上游 sunset，实测返回
            // 410 Gone —— 只配置 `paperVersion`（文档推荐的用法）的用户会直接下载失败，
            // 且旧代码把 404/410 的响应体当成功解析，报出的是
            // "Cannot read properties of undefined (reading 'length')" 这类无意义错误。
            // 解析口径与 tests/lib/serverjar.mjs 一致：取数字 id 最大的 build，
            // 下载项为 downloads['server:default']。
            const apiUrl = `https://fill.papermc.io/v3/projects/paper/versions/${PAPER_VERSION}/builds`;
            const res = await fetch(apiUrl, { headers: { 'user-agent': 'yeow-dev-server' } });
            if (!res.ok) throw new Error(`HTTP ${res.status} from ${apiUrl}`);
            const builds = await res.json();
            if (!Array.isArray(builds) || builds.length === 0) throw new Error(`no Paper builds for ${PAPER_VERSION}`);
            const latest = builds.reduce((a, b) => (Number(b.id) > Number(a.id) ? b : a), builds[0]);
            const dl = latest.downloads?.['server:default'] || Object.values(latest.downloads || {})[0];
            if (!dl || !dl.url) throw new Error(`no downloadable artifact for Paper ${PAPER_VERSION} build ${latest.id}`);
            await download(dl.url, PAPER_PATH);
            ok(`Paper downloaded (build ${latest.id})`);
        } catch (e) {
            fail('Download failed: ' + e.message);
            console.log('  Manually download to: ' + PAPER_PATH);
            console.log('  Or set "paperJar" in yeow.config.json dev section');
            process.exit(1);
        }
    }
}

function buildPlugin() {
    info('Building plugin...');
    try { execSync('node .yeow/build.js', { cwd: ROOT, stdio: 'inherit', env: { ...process.env, YEOW_DEV: 'true' }, windowsHide: true }); ok('Plugin built'); }
    catch (e) { fail('Build failed: ' + e.message); process.exit(1); }
}

function copyToPlugins(src, label) {
    const d = resolve(SERVER, 'plugins'); mkdirSync(d, { recursive: true });
    copyFileSync(src, resolve(d, basename(src))); ok(`${label} copied`);
}

function copyToYeowDir(src, label) {
    const d = resolve(SERVER, 'plugins', 'Yeow'); mkdirSync(d, { recursive: true });
    copyFileSync(src, resolve(d, basename(src))); ok(`${label} copied`);
}

/** Remove a previously deployed dev plugin JAR so it cannot conflict with the .yeow.zip in plugins/Yeow/. */
function removeStaleDevJar() {
    const stale = resolve(SERVER, 'plugins', `${cfg.name}-${cfg.version}.jar`);
    if (existsSync(stale)) {
        rmSync(stale, { force: true });
        warn(`Removed stale dev JAR: ${basename(stale)} (conflicts with plugins/Yeow .yeow.zip)`);
    }
}

/**
 * 清掉 plugins/ 里**其他版本**的运行时 jar。
 *
 * 运行时文件名带版本（`yeow-runtime-<v>.jar`），升级运行时后旧 jar 会留在 plugins/ 里，
 * Paper 会同时加载两个运行时插件（重复注册、命令冲突、事件双发），而现象通常只是
 * "行为诡异"，很难联想到是旧 jar 没删。
 */
function removeStaleRuntimeJars() {
    const d = resolve(SERVER, 'plugins');
    if (!existsSync(d)) return;
    const current = basename(RUNTIME);
    for (const f of readdirSync(d)) {
        if (!/^yeow-runtime(-folia)?-.*\.jar$/.test(f) || f === current) continue;
        rmSync(resolve(d, f), { force: true });
        warn(`Removed stale runtime JAR: ${f}`);
    }
}

async function initServer() {
    const jar = resolve(SERVER, PAPER_JAR);
    if (!existsSync(jar)) copyFileSync(PAPER_PATH, jar);
    const eula = resolve(SERVER, 'eula.txt');
    if (existsSync(eula) && readFileSync(eula, 'utf-8').includes('eula=true')) return;

    if (EULA) {
        if (!existsSync(resolve(SERVER, 'server.properties'))) {
            info('Initializing...');
            await new Promise(r => { const p = spawn(JAVA_BIN, [`-Xmx${DEV_MEMORY}`, `-Xms${DEV_MEMORY}`, '-jar', jar, '--nogui'], { cwd: SERVER, stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true }); setTimeout(() => { p.kill(); r(); }, 120000); p.on('exit', r); p.on('error', r); });
        }
        writeFileSync(eula, 'eula=true\n'); ok('EULA auto-accepted');
    } else {
        console.log(`\n   Press Enter to accept Mojang EULA:`);
        await new Promise(r => process.stdin.once('data', () => { writeFileSync(eula, 'eula=true\n'); ok('EULA accepted'); r(); }));
    }
}

function serverProps(port) {
    const f = resolve(SERVER, 'server.properties');
    const m = { 'server-port': String(port), 'online-mode': 'false', 'spawn-protection': '0', 'enable-command-block': 'true', 'max-players': '10', 'difficulty': 'easy', 'motd': cfg.name || 'Yeow Dev' };
    if (existsSync(f)) {
        for (const l of readFileSync(f, 'utf-8').split('\n')) { const eq = l.indexOf('='); if (eq > 0 && !l.startsWith('#')) { const k = l.substring(0, eq).trim(); if (!m[k]) m[k] = l.substring(eq + 1).trim(); } }
    }
    let out = ''; for (const [k, v] of Object.entries(m)) out += `${k}=${v}\n`;
    writeFileSync(f, out);
}

// ── Hot Reload via WebSocket ────────────────────────────────────
function startHotReload() {
    const srcDir = resolve(ROOT, 'src');
    const assetsDir = resolve(ROOT, 'assets');
    if (!existsSync(srcDir)) return;

    let timer = null;
    let building = false;
    const ext = existsSync(resolve(srcDir, 'index.ts')) ? 'ts' : 'js';

    const rebuildAndNotify = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
            if (building) return;
            building = true;
            info('Source changed, rebuilding...');
            try {
                execSync('node .yeow/build.js', { cwd: ROOT, stdio: 'pipe', env: { ...process.env, YEOW_DEV: 'true' }, windowsHide: true });
                const compiled = resolve(ROOT, 'dist', '.dev', 'main.js');
                if (existsSync(compiled)) {
                    const devAssets = resolve(ROOT, 'dist', '.dev', '.assets');
                    // 权限随热重载一并刷新：构建脚本（build.js）已把 computedPermissions 回写至 yeow.config.json
                    let permissions = [];
                    try {
                        permissions = JSON.parse(readFileSync(resolve(ROOT, 'yeow.config.json'), 'utf-8')).computedPermissions || [];
                    } catch {}
                    broadcast({
                        type: 'hot-reload',
                        plugin: cfg.name,
                        codeFile: compiled.replace(/\\/g, '/'),
                        assetsDir: existsSync(devAssets) ? devAssets.replace(/\\/g, '/') : null,
                        permissions,
                    });
                    _consumer = null;
                    ok('Hot reload sent via WebSocket' + (permissions.length ? ` (permissions ${permissions.length})` : ''));
                }
            } catch (e) {
                fail('Build failed: ' + e.message);
                broadcast({ type: 'build-error', plugin: cfg.name, error: e.message });
            }
            building = false;
        }, 300);
    };

    watch(srcDir, { recursive: true }, (event, file) => {
        if (!file || !file.endsWith('.' + ext)) return;
        rebuildAndNotify();
    });

    if (existsSync(assetsDir)) {
        watch(assetsDir, { recursive: true }, (event, file) => {
            rebuildAndNotify();
        });
    }

    // Worker 源码目录（dev.worker[].entry 所在目录）变化 → 重建（worker 随主插件热重载重建）
    const workerCfg = (cfg.dev && cfg.dev.worker) || [];
    const watchedWorkerDirs = new Set();
    for (const w of workerCfg) {
        if (!w?.entry) continue;
        const dir = resolve(ROOT, dirname(w.entry));
        if (!existsSync(dir) || watchedWorkerDirs.has(dir)) continue;
        watchedWorkerDirs.add(dir);
        watch(dir, { recursive: true }, (event, file) => {
            if (!file || !/\.(ts|js|mjs)$/.test(file)) return;
            rebuildAndNotify();
        });
    }

    info(`Watching src/ + assets/${watchedWorkerDirs.size > 0 ? ' + worker dirs' : ''} for changes (WebSocket hot reload)`);
}

// ── Source-Mapped Error Display ─────────────────────────────────
let _consumer = null;
async function getSourceMapConsumer() {
    if (_consumer) return _consumer;
    const mapFile = resolve(ROOT, 'dist', '.dev', 'main.js.map');
    if (!existsSync(mapFile)) return null;
    try {
        const raw = JSON.parse(readFileSync(mapFile, 'utf-8'));
        _consumer = await new SourceMapConsumer(raw);
        return _consumer;
    } catch { return null; }
}

/** 查找 Worker 的 source-map 文件（产物位于 dist/.dev/.assets/<id>/worker/<name>.js.map）。 */
function findWorkerMapFile(workerName) {
    const assetsRoot = resolve(ROOT, 'dist', '.dev', '.assets');
    if (!existsSync(assetsRoot)) return null;
    for (const id of readdirSync(assetsRoot)) {
        const mapFile = resolve(assetsRoot, id, 'worker', workerName + '.js.map');
        if (existsSync(mapFile)) return mapFile;
    }
    return null;
}

/** Worker 的 source-map（产物位于 dist/.dev/.assets/<id>/worker/<name>.js(.map)）。 */
let _workerConsumers = {};
async function getWorkerSourceMapConsumer(workerName) {
    if (_workerConsumers[workerName]) return _workerConsumers[workerName];
    try {
        const mapFile = findWorkerMapFile(workerName);
        if (mapFile) {
            const raw = JSON.parse(readFileSync(mapFile, 'utf-8'));
            _workerConsumers[workerName] = await new SourceMapConsumer(raw);
            return _workerConsumers[workerName];
        }
    } catch { /* 未找到 */ }
    _workerConsumers[workerName] = null;
    return null;
}

async function printFormattedReport(err) {
    const c = { r: '\x1b[0m', R: '\x1b[31m', Y: '\x1b[33m', C: '\x1b[36m', B: '\x1b[1m', D: '\x1b[2m', g: '\x1b[32m' };
    const isWarning = err.type === 'js-warning';
    const head = isWarning ? 'JS Warning' : 'JS Error';
    const headColor = isWarning ? c.Y : c.R;
    const isWorker = err.origin && err.origin !== 'main';
    let out = isWorker
        ? `\n${headColor}${c.B}  ${head} in Worker [${err.origin}]${c.r}\n`
        : `\n${headColor}${c.B}  ${head} [${err.plugin}]${c.r}\n`;
    if (err.context) out += `  ${c.D}context: ${err.context}${c.r}\n`;
    if (err.code) out += `  ${c.D}code: ${err.code}${c.r}\n`;
    out += `  ${c.Y}${err.message}${c.r}\n`;
    if (err.details && typeof err.details === 'object') {
        out += `  ${c.D}details: ${JSON.stringify(err.details)}${c.r}\n`;
    }

    // 产物文件名：主插件 main.js；Worker <name>.js
    const bundleName = isWorker ? err.origin + '.js' : 'main.js';
    const bundleRe = new RegExp(bundleName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ':(\\d+):(\\d+)');
    const hasBundle = err.stack?.match(bundleRe) || err.fileName === bundleName;
    let consumer = null;
    if (hasBundle) {
        consumer = isWorker ? await getWorkerSourceMapConsumer(err.origin) : await getSourceMapConsumer();
    }
    if (hasBundle && !consumer) {
        const mapFile = isWorker ? findWorkerMapFile(err.origin) : resolve(ROOT, 'dist', '.dev', 'main.js.map');
        out += `  ${c.D}(source-map not found: ${mapFile && existsSync(mapFile) ? 'exists but failed to parse' : 'missing at ' + (mapFile || '.assets/<id>/worker/' + err.origin + '.js.map')})${c.r}\n`;
    }

    const frames = [];
    if (err.stack) {
        for (const rawLine of err.stack.split('\n')) {
            const m = rawLine.match(/at\s+(?:\S+\s+)?\(?([^\\/\s()]+\.js):(\d+):(\d+)\)?/);
            if (m && consumer && (isWorker ? m[1] === bundleName : m[1] === 'main.js')) {
                const orig = consumer.originalPositionFor({ line: parseInt(m[2]), column: parseInt(m[3]) });
                if (!orig?.source) {
                    const orig2 = consumer.originalPositionFor({ line: parseInt(m[2]), column: parseInt(m[3]) - 1 });
                    if (orig2?.source) { orig.source = orig2.source; orig.line = orig2.line; orig.column = orig2.column; }
                }
                frames.push({ orig, raw: rawLine });
            } else {
                frames.push({ raw: rawLine });
            }
        }
    }

    let ctxFrame = frames.find(f => f.orig?.source?.match(/[\\/]src[\\/]/) && !f.orig.source.includes('node_modules'))?.orig || null;

    if (ctxFrame?.source && ctxFrame.line && consumer) {
        const srcPath = ctxFrame.source.replace(/^\.\.\/\.\.\//, '');
        const ctxRaw = frames.find(f => f.orig === ctxFrame)?.raw || '';
        const fnM = ctxRaw.match(/at\s+(\S+)\s+\(/);
        const fnS = fnM ? fnM[1] + ' ' : '';
        out += `  ${c.C}at ${fnS}(${srcPath}:${ctxFrame.line}:${ctxFrame.column})${c.r}\n`;
        const content = consumer.sourceContentFor(ctxFrame.source);
        if (content) {
            const lines = content.split('\n');
            const start = Math.max(0, ctxFrame.line - 3);
            const end = Math.min(lines.length, ctxFrame.line + 2);
            for (let i = start; i < end; i++) {
                const prefix = i === ctxFrame.line - 1 ? c.R + '  →' : '   ';
                out += `  ${prefix} ${c.D}${String(i + 1).padStart(4)}|${c.r} ${lines[i]}\n`;
                if (i === ctxFrame.line - 1 && ctxFrame.column > 0) {
                    const col = Math.max(0, ctxFrame.column);
                    const indent = ' '.repeat(String(i + 1).padStart(4).length) + '| ';
                    const caret = ' '.repeat(col) + c.R + '^' + c.r;
                    out += `  ${c.R}  →${c.r} ${indent}${caret}\n`;
                }
            }
        }
    }

    if (frames.length > 0) {
        out += `  ${c.D}Stack:${c.r}\n`;
        for (const f of frames) {
            if (f.orig?.source) {
                const srcPath = f.orig.source.replace(/^\.\.\/\.\.\//, '');
                const fnMatch = f.raw.match(/at\s+(\S+)\s+\(/);
                const fn = fnMatch ? fnMatch[1] + ' ' : '';
                const isUser = srcPath.startsWith('src/');
                const style = isUser ? c.B + c.g : c.D;
                out += `  ${style}    at ${fn}(${srcPath}:${f.orig.line}:${f.orig.column})${c.r}\n`;
            } else {
                const internal = f.raw.includes('init.js') || f.raw.includes('unknown.js') ? ' (internal)' : '';
                out += `${c.D}  ${f.raw}${internal}${c.r}\n`;
            }
        }
    }
    console.log(out);
}

function startServer() {
    // 不设 -Dstdout.encoding=UTF-8：前台路径 stdout 直接继承控制台（stdio: inherit），
    // 强制 UTF-8 会在 GBK 控制台产生中文乱码；不设时 JVM 自动匹配控制台编码。
    const jvmArgs = [`-Xmx${DEV_MEMORY}`, `-Xms${DEV_MEMORY}`, '-Dfile.encoding=UTF-8',
        ...(DAEMON ? ['-Dstdout.encoding=UTF-8', '-Dstderr.encoding=UTF-8'] : []),
        '-Dyeow.dev=true', '-Dyeow.ws.port=' + WS_PORT];
    info(`\nStarting Paper ${PAPER_VERSION} server...`);
    proc = spawn(JAVA_BIN, [...jvmArgs, '-jar', resolve(SERVER, PAPER_JAR), '--nogui'], { cwd: SERVER, stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true });
    if (DAEMON) {
        const prev = readBackgroundState() || {};
        writeBackgroundState({
            ...prev,
            nodePid: process.pid,
            serverPid: proc.pid,
            port: cfg.dev?.port || 17367,
            logFile: DEV_LOG,
            startedAt: prev.startedAt || new Date().toISOString(),
            status: 'running',
        });
    }
    proc.on('exit', code => {
        warn(`Server exited (${code})`);
        if (DAEMON) removeBackgroundState();
        if (wss) wss.close();
        // 非计划退出（崩溃）必须以非零码结束：一律 exit(0) 会让 `npm run dev` 在脚本/CI 里
        // 看起来是成功的，只能靠人读日志才能发现服务端早就挂了。
        process.exit(stopping ? 0 : (code ?? 1));
    });
    process.stdin.on('data', d => { if (proc && !proc.killed) try { proc.stdin.write(d); } catch {} });
}

async function main() {
    console.log(`\n${c.b}${c.B}  Yeow Dev Server${c.r}\n`);
    if (!existsSync(RUNTIME)) { fail(`Runtime JAR not found: ${RUNTIME}`); process.exit(1); }

    // JDK 版本前置校验（yeow.config.json 的 java）：早于任何下载/构建
    checkJavaVersion();

    startWebSocket();
    await ensurePaper();
    mkdirSync(SERVER, { recursive: true });
    await initServer();
    serverProps(cfg.dev?.port || 17367);
    buildPlugin();
    removeStaleDevJar();
    removeStaleRuntimeJars();
    copyToYeowDir(resolve(ROOT, 'dist', 'plugins', `${cfg.name}-${cfg.version}.yeow.zip`), 'Plugin (.yeow.zip → plugins/Yeow/)');
    copyToPlugins(RUNTIME, 'Runtime');

    startHotReload();
    startServer();
}

async function boot() {
    if (START_CMD) { await startBackground(); return; }
    if (STOP_CMD) { await stopBackground(); return; }
    if (LIST_CMD) { listBackground(); return; }
    if (LOG_CMD) { showBackgroundLog(); return; }
    await main();
}

boot().catch(e => { fail(e.message); process.exit(1); });