// Minecraft（JVM 系）服务器的共享适配实现：Paper / Folia 组合本工厂 + 各自的 jar 解析。
// 契约见 suite.mjs：start({ pluginPackages, onLine, onReady, onExit, options }) -> { stop(), kill() }。
// 假玩家由套件核心默认提供（minecraft-protocol / 1.21.4）；平台不兼容时适配器可实现 connectClients 覆盖。
import { existsSync, mkdirSync, writeFileSync, copyFileSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';

/** 从目录挑最新匹配 jar（按文件名排序取最后一个）。 */
export function newestJar(dir, matches) {
  if (!existsSync(dir)) return null;
  const jars = readdirSync(dir).filter((n) => n.endsWith('.jar') && matches(n)).sort();
  return jars.length ? join(dir, jars[jars.length - 1]) : null;
}

/**
 * 在 server.properties 中 upsert 若干键（保留其它用户设置；文件不存在则创建）。
 * 用于注入**确定性世界**参数（固定种子 / 关闭结构），使前后两次运行的对比有意义。
 */
export function patchServerProperties(file, kv) {
  let text = '';
  try { if (existsSync(file)) text = readFileSync(file, 'utf8'); } catch { /* 视为空 */ }
  const seen = new Set();
  const out = text.split(/\r?\n/).map((line) => {
    const m = /^([^#=\s][^=]*)=/.exec(line);
    if (m && Object.prototype.hasOwnProperty.call(kv, m[1])) {
      seen.add(m[1]);
      return `${m[1]}=${kv[m[1]]}`;
    }
    return line;
  });
  for (const [k, v] of Object.entries(kv)) if (!seen.has(k)) out.push(`${k}=${v}`);
  while (out.length && out[out.length - 1] === '') out.pop();
  writeFileSync(file, out.join('\n') + '\n');
}

/**
 * 构造一个 Minecraft JVM 适配器。
 * @param {{name:string, resolveServerJar:(opts)=>Promise<string>, resolveRuntimeJar:(opts)=>string}} platform
 */
export function minecraftAdapter({ name, resolveServerJar, resolveRuntimeJar }) {
  return {
    name,
    async start({ pluginPackages, onLine, onReady, onExit, options }) {
      const serverJar = await resolveServerJar(options);
      const runtimeJar = await resolveRuntimeJar({ ...options, log: onLine }); // 解析内部可等待"构建产物稳定"
      if (!existsSync(runtimeJar)) throw new Error(`runtime artifact not found: ${runtimeJar}`);

      const serverDir = options.serverDir;
      const pluginsDir = join(serverDir, 'plugins');
      const yeowDir = join(pluginsDir, 'Yeow');
      mkdirSync(serverDir, { recursive: true });

      // 世界数据每次运行重建：上次运行残留的实体（假玩家曾被残留僵尸击杀）/PDC/方块改动
      // 会让协同断言不稳定。`--keep-world` 可保留以加速本地反复调试。
      if (!options.keepWorld) {
        for (const d of ['world', 'world_nether', 'world_the_end']) {
          rmSync(join(serverDir, d), { recursive: true, force: true });
        }
      }

      // 服务器基础文件
      if (!existsSync(join(serverDir, 'eula.txt'))) writeFileSync(join(serverDir, 'eula.txt'), 'eula=true\n');
      const propsFile = join(serverDir, 'server.properties');
      if (!existsSync(propsFile)) {
        writeFileSync(propsFile,
          `online-mode=false\nserver-port=${options.port}\nspawn-protection=0\nmax-players=20\ndifficulty=easy\n`);
      }
      // **端口每次都必须改写**：端口现在是动态分配的（并行矩阵为每条版本行预留不同端口），
      // 沿用旧 `server.properties` 会让服务器监听旧端口、而套件/客户端连新端口 ⇒ ECONNREFUSED，
      // 表现为"假客户端没连上 → player.join 失败 → 一连串客户端断言红"。
      patchServerProperties(propsFile, { 'server-port': String(options.port) });
      // **确定性世界（默认开启）**：测试世界每次运行都会重建；随机种子会让地形（海洋/树冠/虚空/冰面）
      // 在两次运行间不同，从而把实体/方块/事件类断言变成"看运气"、让多版本矩阵结果不可复现。
      // 固定种子 + 关闭结构生成后，同一次改动的前后对比才有意义。
      //   · `E2E_SEED=<值>` 指定种子；`E2E_RANDOM_SEED=1` 关闭（回到随机种子，用于模糊/复现地形相关 bug）。
      //   · `--keep-world` 复用旧世界时种子不生效（属预期）。
      if (process.env.E2E_RANDOM_SEED !== '1') {
        patchServerProperties(propsFile, {
          'level-seed': process.env.E2E_SEED || 'yeow-e2e',
          'generate-structures': 'false',
        });
      }

      // 部署 runtime 与服务器 jar
      mkdirSync(pluginsDir, { recursive: true });
      for (const d of [pluginsDir, join(pluginsDir, '.paper-remapped')]) {
        if (!existsSync(d)) continue;
        for (const n of readdirSync(d)) if (/^yeow-runtime.*\.jar$/.test(n)) rmSync(join(d, n), { force: true });
      }
      copyFileSync(runtimeJar, join(pluginsDir, 'yeow-runtime.jar'));
      const serverDest = join(serverDir, basename(serverJar));
      if (resolve(serverJar) !== resolve(serverDest) && !existsSync(serverDest)) copyFileSync(serverJar, serverDest);

      // 加载给定的 Yeow 插件包（.yeow.zip → plugins/Yeow/）
      mkdirSync(yeowDir, { recursive: true });
      for (const n of readdirSync(yeowDir)) if (n.endsWith('.yeow.zip')) rmSync(join(yeowDir, n), { force: true });
      for (const pkg of pluginPackages) copyFileSync(pkg.path, join(yeowDir, basename(pkg.path)));

      // 测试端点：把套件的本地上报端口写进各插件数据目录（`plugins/<name>/e2e.json`）。
      // 插件由此获得 `GET /config`（测试配置，如是否跑 block bench）与 `POST /report`（结果回传）的入口；
      // 套件不再解析服务器日志中的哨兵。运行时 fs 的 plugin 级 base 正是 `plugins/<插件名>`。
      if (!options.e2ePort) throw new Error('suite did not provide options.e2ePort (report endpoint)');
      for (const pkg of pluginPackages) {
        const dataDir = join(pluginsDir, pkg.name);
        mkdirSync(dataDir, { recursive: true });
        writeFileSync(join(dataDir, 'e2e.json'), JSON.stringify({ port: options.e2ePort, plugin: pkg.name }));
      }

      // 启动
      const jvm = ['-Xmx4G', '-Xms4G', '-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8', '-jar', basename(serverDest), '--nogui'];
      // JDK 可按版本切换（矩阵声明/java 17 与 21 并存）：options.javaHome 由 --java-home 传入
      // 只用显式传入的 --java-home；不再隐式回落到 JAVA_HOME（否则用户环境里指向 JBR 等
      // 非标准 JDK 时会被静默采用，服务器 JVM 直接崩溃 0xC0000409）
      const javaHome = options.javaHome ?? null;
      const javaBin = javaHome ? join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
      onLine(`[e2e] starting: ${javaBin} ${jvm.join(' ')}${javaHome ? `  (JAVA_HOME=${javaHome})` : ''}`);
      const proc = spawn(javaBin, jvm, {
        cwd: serverDir,
        stdio: ['pipe', 'pipe', 'pipe'],
        shell: false,
        env: javaHome ? { ...process.env, JAVA_HOME: javaHome } : process.env,
      });

      let buf = '';
      let ready = false;
      const onData = (chunk) => {
        buf += chunk.toString('utf8');
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx).replace(/\r$/, '');
          buf = buf.slice(idx + 1);
          if (!ready && /Done \(.*\)! For help/.test(line)) { ready = true; onReady(); }
          onLine(line);
        }
      };
      proc.stdout.on('data', onData);
      proc.stderr.on('data', onData);
      proc.on('exit', (code) => onExit(code ?? -1));

      return {
        stop() { if (proc.stdin && proc.stdin.writable) { try { proc.stdin.write('stop\n'); return; } catch { /* fall through */ } } try { proc.kill('SIGKILL'); } catch { /* ignore */ } },
        kill() { try { proc.kill('SIGKILL'); } catch { /* ignore */ } },
      };
    },
  };
}
