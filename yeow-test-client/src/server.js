// 可复用的无头 Minecraft 服务器夹具（当前支持 Paper；下载缓存 + 插件部署 + 控制台 + 就绪等待）。
//
// 目标：让 Yeow 插件测试不必再自己写 server launcher；也方便独立使用虚拟客户端做集成测试。
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, copyFileSync, readdirSync, rmSync, statSync, createWriteStream } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { VirtualClient } from './client.js';
import { createTestBridgeClient, waitForTestEndpoint, testEndpointFile } from './bridge.js';

const READY_RE = /Done \([^)]*\)! For help/;
const DOWNLOAD_TIMEOUT_MS = 300_000;

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function defaultCacheDir() {
  return join(homedir(), '.yeow', 'test-client', 'servers');
}

async function findFreePort(host = '127.0.0.1') {
  return new Promise((resolvePort, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', reject);
    srv.listen(0, host, () => {
      const p = srv.address().port;
      srv.close(() => resolvePort(p));
    });
  });
}

function findCachedServerJar(cacheDir, project, version) {
  if (!existsSync(cacheDir)) return null;
  const re = new RegExp(`^${escapeRe(project)}-${escapeRe(version)}-(\\d+)\\.jar$`);
  const hits = readdirSync(cacheDir)
    .map((name) => ({ name, m: re.exec(name) }))
    .filter((x) => x.m && statSync(join(cacheDir, x.name)).size > 1_000_000)
    .sort((a, b) => Number(b.m[1]) - Number(a.m[1]));
  return hits.length ? join(cacheDir, hits[0].name) : null;
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { 'user-agent': 'yeow-test-client' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return res.json();
}

async function downloadFile(url, dest) {
  const res = await fetch(url, {
    headers: { 'user-agent': 'yeow-test-client' },
    signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const tmp = dest + '.part';
  const declared = Number(res.headers.get('content-length') || 0);
  let received = 0;
  const file = createWriteStream(tmp);
  try {
    for await (const chunk of res.body) {
      received += chunk.length;
      if (!file.write(chunk)) await new Promise((r) => file.once('drain', r));
    }
    await new Promise((resolveWrite, rejectWrite) => {
      file.end(() => resolveWrite());
      file.once('error', rejectWrite);
    });
    if (declared > 0 && received !== declared) throw new Error(`truncated download (${received}/${declared} bytes): ${url}`);
    const { renameSync } = await import('node:fs');
    renameSync(tmp, dest);
  } catch (e) {
    try { file.destroy(); } catch { /* ignore */ }
    try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
    throw e;
  }
}

/**
 * 定位或下载服务端 jar（Fill API v3；当前支持 paper / folia）。优先使用缓存；缓存按版本与 build 号选择最高构建。
 */
export async function ensureServerJar({ project = 'paper', version = '1.21.4', cacheDir = defaultCacheDir(), build } = {}) {
  if (project !== 'paper' && project !== 'folia') throw new Error(`unsupported server project: ${project}`);
  mkdirSync(cacheDir, { recursive: true });
  if (build) {
    const f = join(cacheDir, `${project}-${version}-${build}.jar`);
    if (existsSync(f) && statSync(f).size > 1_000_000) return f;
    throw new Error(`${project} ${version} build ${build} 不在缓存中：${f}；请先去掉 build 以自动下载最新构建`);
  }
  const cached = findCachedServerJar(cacheDir, project, version);
  if (cached) return cached;
  const api = `https://fill.papermc.io/v3/projects/${project}/versions/${encodeURIComponent(version)}/builds`;
  const builds = await fetchJson(api);
  if (!Array.isArray(builds) || builds.length === 0) throw new Error(`没有可用的 ${project} 构建：${version}`);
  const latest = builds.reduce((a, b) => (Number(b.id) > Number(a.id) ? b : a), builds[0]);
  const dl = latest.downloads?.['server:default'] || Object.values(latest.downloads || {})[0];
  if (!dl?.url) throw new Error(`${project} ${version} build ${latest.id} 没有可下载构件`);
  const dest = join(cacheDir, dl.name || `${project}-${version}-${latest.id}.jar`);
  await downloadFile(dl.url, dest);
  return dest;
}

/** 兼容旧名称：Paper 服务端 jar。 */
export function ensurePaperJar(options = {}) {
  return ensureServerJar({ ...options, project: 'paper' });
}

export function patchServerProperties(file, patch) {
  const lines = existsSync(file) ? readFileSync(file, 'utf8').split(/\r?\n/) : [];
  const seen = new Set();
  const out = lines.map((line) => {
    const m = /^([^#!=][^=]*)=(.*)$/.exec(line);
    if (!m) return line;
    const key = m[1].trim();
    if (!Object.prototype.hasOwnProperty.call(patch, key)) return line;
    seen.add(key);
    return `${key}=${String(patch[key])}`;
  });
  for (const [k, v] of Object.entries(patch)) {
    if (!seen.has(k)) out.push(`${k}=${String(v)}`);
  }
  writeFileSync(file, out.join('\n').replace(/\n*$/, '\n'));
}

function readPluginPackages(pluginPackages = []) {
  return (pluginPackages || []).map((p) => {
    const path = typeof p === 'string' ? p : p.path;
    if (!path || !existsSync(path)) throw new Error(`plugin package not found: ${path}`);
    return { path: resolve(path), name: typeof p === 'object' ? p.name : null };
  });
}

/**
 * 启动一个离线 Paper 服务器（可选部署 Yeow 运行时与 .yeow.zip 插件）。
 *
 * 返回的句柄：`{ process, dir, port, console(), command(), waitForLog(), connectClient(), stop(), kill(), logs() }`。
 * 若未提供 `runtimeJar`，这就是一个纯 Paper 服务器，可配合 VirtualClient 独立使用。
 */
export async function launchServer(options = {}) {
  const mcVersion = options.mcVersion || options.version || '1.21.4';
  const dir = resolve(options.dir || mkdtempSync(join(tmpdir(), 'yeow-test-server-')));
  const host = options.host || '127.0.0.1';
  let port = Number(options.port ?? 25565);
  if (port === 0) port = await findFreePort(host === '0.0.0.0' ? '127.0.0.1' : host);
  const memory = options.memory || '2G';
  const javaHome = options.javaHome || null;
  const java = options.java || (javaHome
    ? join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java')
    : 'java');
  const serverProject = options.server || 'paper';
  const serverJar = options.serverJar
    ? resolve(options.serverJar)
    : await ensureServerJar({ project: serverProject, version: mcVersion, cacheDir: options.cacheDir || defaultCacheDir() });
  if (!existsSync(serverJar)) throw new Error(`server jar not found: ${serverJar}`);

  mkdirSync(dir, { recursive: true });
  const pluginsDir = join(dir, 'plugins');
  const yeowDir = join(pluginsDir, 'Yeow');
  mkdirSync(pluginsDir, { recursive: true });

  if (!options.keepWorld) {
    for (const d of ['world', 'world_nether', 'world_the_end']) rmSync(join(dir, d), { recursive: true, force: true });
  }

  if (!existsSync(join(dir, 'eula.txt'))) writeFileSync(join(dir, 'eula.txt'), 'eula=true\n');
  const propsFile = join(dir, 'server.properties');
  if (!existsSync(propsFile)) {
    writeFileSync(propsFile, [
      'online-mode=false',
      'white-list=false',
      'spawn-protection=0',
      'max-players=20',
      'difficulty=easy',
      `server-port=${port}`,
      'level-seed=yeow-test',
      'generate-structures=false',
      'view-distance=4',
      'simulation-distance=4',
      '',
    ].join('\n'));
  }
  patchServerProperties(propsFile, {
    'server-port': String(port),
    'white-list': 'false',
    ...(options.onlineMode !== undefined ? { 'online-mode': String(options.onlineMode) } : {}),
    ...(options.seed !== undefined ? { 'level-seed': String(options.seed) } : {}),
    ...(options.properties || {}),
  });

  // 部署 Yeow 运行时（如果提供）。先清理旧的运行时 jar，避免加载残留版本。
  if (options.runtimeJar) {
    const runtimeJar = resolve(options.runtimeJar);
    if (!existsSync(runtimeJar)) throw new Error(`runtime jar not found: ${runtimeJar}`);
    for (const d of [pluginsDir, join(pluginsDir, '.paper-remapped')]) {
      if (!existsSync(d)) continue;
      for (const n of readdirSync(d)) if (/^yeow-runtime.*\.jar$/.test(n)) rmSync(join(d, n), { force: true });
    }
    copyFileSync(runtimeJar, join(pluginsDir, 'yeow-runtime.jar'));
    mkdirSync(yeowDir, { recursive: true });
    const runtimeDir = join(yeowDir, 'runtime');
    mkdirSync(runtimeDir, { recursive: true });
    const configFile = join(runtimeDir, 'config.yml');
    const configText = options.runtimeConfig
      ?? 'http:\n  pending-timeout-ms: 2000\n  sweep-interval-ms: 500\nprofile:\n  enabled: true\ntest:\n  enabled: true\n';
    writeFileSync(configFile, configText);

    // Yeow 插件包：清除旧 .yeow.zip，再部署本次指定包。
    mkdirSync(yeowDir, { recursive: true });
    for (const n of readdirSync(yeowDir)) if (n.endsWith('.yeow.zip')) rmSync(join(yeowDir, n), { force: true });
    for (const pkg of readPluginPackages(options.pluginPackages)) {
      copyFileSync(pkg.path, join(yeowDir, basename(pkg.path)));
    }
  }

  // 任何普通 Paper 插件 jar（非 Yeow 包）。
  for (const p of options.plugins || []) {
    const path = resolve(typeof p === 'string' ? p : p.path);
    if (!existsSync(path)) throw new Error(`plugin jar not found: ${path}`);
    copyFileSync(path, join(pluginsDir, basename(path)));
  }

  const child = spawn(java, [
    `-Xms${memory}`, `-Xmx${memory}`, '-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8',
    '-jar', serverJar, '--nogui',
  ], {
    cwd: dir,
    stdio: ['pipe', 'pipe', 'pipe'],
    shell: false,
    env: {
      ...process.env,
      ...(javaHome ? { JAVA_HOME: javaHome } : {}),
      ...(options.env || {}),
    },
  });

  const handle = new EventEmitter();
  handle.dir = dir;
  handle.host = host;
  handle.port = port;
  handle.mcVersion = mcVersion;
  handle.server = serverProject;
  handle.serverJar = serverJar;
  handle.process = child;
  handle.pluginsDir = pluginsDir;
  handle.yeowDir = yeowDir;
  handle._lines = [];
  handle._ready = false;
  handle._exited = false;
  handle._exitCode = null;
  handle.onLine = options.onLine || null;

  const pushLine = (line) => {
    handle._lines.push(line);
    if (handle._lines.length > 2000) handle._lines.shift();
    if (typeof handle.onLine === 'function') {
      try { handle.onLine(line); } catch { /* ignore */ }
    }
    handle.emit('line', line);
    if (!handle._ready && READY_RE.test(line)) {
      handle._ready = true;
      handle.emit('ready');
    }
  };
  let buf = '';
  const onData = (chunk) => {
    buf += chunk.toString('utf8');
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).replace(/\r$/, '');
      buf = buf.slice(idx + 1);
      pushLine(line);
    }
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('error', (err) => {
    handle._exited = true;
    handle._spawnError = err;
    pushLine(`[launch error] ${err.message}`);
    handle.emit('exit', -1);
  });
  child.on('exit', (code) => {
    handle._exited = true;
    handle._exitCode = code ?? -1;
    handle.emit('exit', handle._exitCode);
  });

  handle.logs = () => handle._lines.slice();
  handle.exited = () => handle._exited;
  handle.console = (line) => {
    if (handle._exited || !child.stdin?.writable) throw new Error('server stdin is not writable');
    child.stdin.write(String(line).replace(/^\s*\/+/, '') + '\n');
  };
  handle.command = handle.console;
  handle.waitForLog = (pattern, { timeout = 15000, from = 0 } = {}) => new Promise((resolveLog, rejectLog) => {
    const re = pattern instanceof RegExp ? pattern : new RegExp(String(pattern));
    const check = (line) => {
      if (!re.test(line)) return false;
      cleanup();
      resolveLog(line);
      return true;
    };
    let timer;
    const onLine = (line) => { if (!check(line)) return; };
    const onExit = () => {
      cleanup();
      rejectLog(new Error(`server exited (${handle._exitCode}) before log pattern matched: ${pattern}`));
    };
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      handle.off('line', onLine);
      handle.off('exit', onExit);
    };
    for (const line of handle._lines.slice(from)) if (re.test(line)) { resolveLog(line); return; }
    handle.on('line', onLine);
    handle.on('exit', onExit);
    timer = setTimeout(() => {
      cleanup();
      rejectLog(new Error(`timeout waiting for server log: ${pattern}`));
    }, timeout);
    timer.unref?.();
  });
  handle.connectClient = async (clientOptions = {}) => VirtualClient.connect({
    host: host === '0.0.0.0' ? '127.0.0.1' : host,
    port,
    version: mcVersion,
    username: clientOptions.username || `Bot${Date.now() % 100000}`,
    timeout: clientOptions.timeout || 20000,
    ...clientOptions,
  });
  handle.testEndpointFile = () => testEndpointFile(dir);
  handle.waitForTestEndpoint = (opts = {}) => waitForTestEndpoint(dir, opts);
  handle.bridge = async (opts = {}) => createTestBridgeClient(dir, opts);
  handle.stop = async ({ timeout = 15000 } = {}) => {
    if (!handle._exited) {
      try { handle.console('stop'); } catch { /* stdin may be closed */ }
      await new Promise((resolveStop) => {
        if (handle._exited) { resolveStop(); return; }
        const timer = setTimeout(() => {
          try { child.kill('SIGKILL'); } catch { /* ignore */ }
          resolveStop();
        }, timeout);
        handle.once('exit', () => { clearTimeout(timer); resolveStop(); });
      });
    }
    return handle._exitCode;
  };
  handle.kill = () => { try { child.kill('SIGKILL'); } catch { /* ignore */ } };

  // 等待服务器就绪；若提前退出，带上最后日志，便于直接定位。
  await new Promise((resolveReady, rejectReady) => {
    if (handle._ready) { resolveReady(); return; }
    if (handle._exited) {
      rejectReady(new Error(`server exited before ready (${handle._exitCode}):\n${handle._lines.slice(-30).join('\n')}`));
      return;
    }
    const timeout = Number(options.readyTimeout ?? 120000);
    let timer;
    const done = (err) => {
      clearTimeout(timer);
      handle.off('ready', onReady);
      handle.off('exit', onExit);
      if (err) rejectReady(err); else resolveReady();
    };
    const onReady = () => done();
    const onExit = () => done(new Error(`server exited before ready (${handle._exitCode}):\n${handle._lines.slice(-30).join('\n')}`));
    handle.once('ready', onReady);
    handle.once('exit', onExit);
    timer = setTimeout(() => done(new Error(`server did not become ready within ${timeout}ms:\n${handle._lines.slice(-30).join('\n')}`)), timeout);
    timer.unref?.();
  });

  return handle;
}

/** 语义化别名：启动带 Yeow 运行时 + 插件包的测试服务器（调用方需提供 runtimeJar / pluginPackages）。 */
export function launchYeowServer(options = {}) {
  return launchServer(options);
}
