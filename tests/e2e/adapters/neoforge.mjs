// NeoForge 适配器（开发预览）：以**开发模式**启动 NeoForge 服务器。
//
// 与 Paper/Folia 的根本差异：
//   · 没有独立的 server jar —— 服务器由 `gradle :versions:<mc>:runServer` 启动，
//     运行时模组来自本仓库源码（MDG 生成 patched MC + 依赖）；
//   · gameDir 通过 `-PyeowRunDir=<abs>` 指到套件给的本目录（与 Paper 的 server-<mc> 同构）；
//   · 插件包只支持 `.yeow.zip`，放 `<gameDir>/yeow/`；插件数据目录是 `<gameDir>/yeow/plugins/<name>/`；
//   · 26.x 的 configuration 阶段要求客户端回 `pong`（已在 tests/lib/mc.mjs 的 connectFake 里处理）。
import { spawn, spawnSync } from 'node:child_process';
import { basename, join } from 'node:path';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { patchServerProperties } from './minecraft.mjs';

/** 已配置的 MC 行（与 versions/ 目录一致）。 */
const SUPPORTED_LINES = ['26.1', '26.2', '26.3'];

/** `26.1.2` → `26.1`（无混淆时代之后按 主.次 分线）。 */
export function mcLineOf(mc) {
  const m = /^(\d+)\.(\d+)/.exec(String(mc));
  if (!m) throw new Error(`cannot derive the NeoForge MC line from '${mc}'`);
  return `${m[1]}.${m[2]}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function neoforgeAdapter() {
  return {
    name: 'neoforge',
    async start({ pluginPackages, onLine, onReady, onExit, options }) {
      const line = mcLineOf(options.mcVersion);
      if (!SUPPORTED_LINES.includes(line)) {
        throw new Error(`NeoForge runtime is not configured for MC ${line} (known lines: ${SUPPORTED_LINES.join(', ')})`);
      }
      const neoforgeDir = join(options.root, 'yeow-runtime', 'jvm', 'neoforge');
      const versionDir = join(neoforgeDir, 'versions', line);
      if (!existsSync(join(versionDir, 'build.gradle'))) {
        throw new Error(`missing Gradle project for NeoForge ${line}: ${versionDir}`);
      }

      const serverDir = options.serverDir;
      const yeowDir = join(serverDir, 'yeow');
      mkdirSync(yeowDir, { recursive: true });

      // 世界每次重建（与 Paper 适配器同语义；实体/PDC/方块残留会让协同断言不稳定）
      if (!options.keepWorld) {
        for (const d of ['world', 'world_nether', 'world_the_end']) {
          rmSync(join(serverDir, d), { recursive: true, force: true });
        }
      }

      if (!existsSync(join(serverDir, 'eula.txt'))) writeFileSync(join(serverDir, 'eula.txt'), 'eula=true\n');
      const propsFile = join(serverDir, 'server.properties');
      if (!existsSync(propsFile)) {
        writeFileSync(propsFile, 'online-mode=false\nspawn-protection=0\nmax-players=20\ndifficulty=easy\n');
      }
      // 端口每次改写（矩阵并行时端口是动态分配的）；确定性世界（固定种子 + 关闭结构）
      patchServerProperties(propsFile, { 'server-port': String(options.port), 'online-mode': 'false' });
      if (process.env.E2E_RANDOM_SEED !== '1') {
        patchServerProperties(propsFile, {
          'level-seed': process.env.E2E_SEED || 'yeow-e2e',
          'generate-structures': 'false',
        });
      }

      // 插件包（只支持 .yeow.zip）→ <gameDir>/yeow/
      for (const n of readdirSync(yeowDir)) {
        if (n.endsWith('.yeow.zip')) rmSync(join(yeowDir, n), { force: true });
      }
      for (const pkg of pluginPackages) copyFileSync(pkg.path, join(yeowDir, basename(pkg.path)));

      // 上报端点：插件数据目录 = <gameDir>/plugins/<name>（core 的平台无关约定：
      // `Path.of("plugins", name)` 相对**服务端工作目录**；运行时数据根 <gameDir>/yeow 是另一处）。
      // 同时写一份到 <gameDir>/yeow/plugins/<name>，兼容"cwd 与 gameDir 不一致"的启动方式。
      if (!options.e2ePort) throw new Error('suite did not provide options.e2ePort (report endpoint)');
      for (const pkg of pluginPackages) {
        for (const base of [join(serverDir, 'plugins'), join(yeowDir, 'plugins')]) {
          const dataDir = join(base, pkg.name);
          mkdirSync(dataDir, { recursive: true });
          writeFileSync(join(dataDir, 'e2e.json'), JSON.stringify({ port: options.e2ePort, plugin: pkg.name }));
        }
      }

      // 运行时配置：http 清扫压到秒级 + 打开 profile（profiler 探针前置）
      const runtimeDir = join(yeowDir, 'runtime');
      mkdirSync(runtimeDir, { recursive: true });
      writeFileSync(join(runtimeDir, 'config.yml'),
        'http:\n  pending-timeout-ms: 2000\n  sweep-interval-ms: 500\nprofile:\n  enabled: true\n');

      // 启动：Gradle 开发服务器（gameDir 指到套件目录）
      const gradleBin = process.platform === 'win32' ? 'gradle.exe' : 'gradle';
      const args = [
        '-p', neoforgeDir, `:versions:${line}:runServer`,
        '--no-daemon', '--console=plain',
        `-PyeowRunDir=${serverDir}`,
      ];
      const env = { ...process.env };
      if (options.javaHome) env.JAVA_HOME = options.javaHome; // Gradle 自身用的 JDK（服务器由 toolchain 25 跑）
      onLine(`[e2e] starting NeoForge dev server: ${gradleBin} ${args.join(' ')}${options.javaHome ? `  (JAVA_HOME=${options.javaHome})` : ''}`);

      const proc = spawn(gradleBin, args, {
        cwd: neoforgeDir,
        stdio: ['pipe', 'pipe', 'pipe'],
        shell: false,
        env,
      });

      let buf = '';
      let ready = false;
      let exited = false;
      const onData = (chunk) => {
        buf += chunk.toString('utf8');
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const lineText = buf.slice(0, idx).replace(/\r$/, '');
          buf = buf.slice(idx + 1);
          if (!ready && /Done \(.*\)! For help/.test(lineText)) { ready = true; onReady(); }
          onLine(lineText);
        }
      };
      proc.stdout.on('data', onData);
      proc.stderr.on('data', onData);
      proc.on('exit', (code) => { exited = true; onExit(code ?? -1); });

      const killTree = () => {
        try {
          if (process.platform === 'win32') {
            // Gradle 会 fork 服务器 JVM：按进程树杀，否则只杀 gradle、服务器继续占端口
            spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
          } else {
            proc.kill('SIGKILL');
          }
        } catch { /* ignore */ }
      };

      return {
        // **没有 command()**：Gradle 的 runServer 不会把父进程 stdin 转给服务器控制台
        //（实测：写入 `say …` 无任何回显）。套件据此跳过 `/yeow` 相关探针（profiler / reload /
        // 命令归属 / http 清扫），其余断言照常跑。需要补齐控制台通道时，用 NeoForge 原生 RCON
        // （server.properties 的 enable-rcon/rcon.password）实现 command() 即可，套件无需改动。
        async stop() {
          try { proc.stdin.write('stop\n'); } catch { /* 不会到达服务器，兜底强杀 */ }
          // 8s 内没退出就按进程树强杀，保证套件 20s 的停服宽限期内一定有结果
          //（强杀不保存世界；e2e 每次重建世界，可接受）。
          const deadline = Date.now() + 8_000;
          while (Date.now() < deadline && !exited) await sleep(300);
          if (!exited) killTree();
        },
        kill: killTree,
        exited: () => exited,
      };
    },
  };
}

