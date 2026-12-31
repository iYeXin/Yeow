import type { Suite } from '../lib/suite.js';
import { envSuite } from './env.js';
import { coreSuite } from './core.js';
import { serverSuite } from './server.js';
import { taskSuite } from './task.js';
import { timerSuite } from './timer.js';
import { utilSuite } from './util.js';
import { fsSuite } from './fs.js';
import { assetsSuite } from './assets.js';
import { logSuite } from './log.js';
import { netSuite } from './net.js';
import { worldSuite } from './world.js';
import { snapSuite } from './snap.js';
import { commandSuite } from './command.js';
import { pdcSuite } from './pdc.js';
import { workerSuite } from './worker.js';
import { serviceSuite } from './service.js';
import { benchSuite } from './bench.js';
import { blockBenchSuite } from './blockbench.js';
import { interactSuite } from './interact.js';
import { eventsSuite } from './events.js';
import { extraEventsSuite } from './extra-events.js';
import { clientExtraSuite } from './client-extra.js';
import { playerExtraSuite } from './player-extra.js';
import { entityExtraSuite } from './entity-extra.js';
import { worldExtraSuite } from './world-extra.js';
import { bossbarSuite } from './bossbar.js';
import { scoreboardSuite } from './scoreboard.js';
import { permissionSuite } from './permission.js';

/**
 * 套件注册表：新增一项能力 = 新增一个 suites/<capability>.ts 并在此登记。
 * 执行顺序：run（静态）→ onJoin（假玩家加入）→ finalize（协同结束，断言事件观测值）。
 * `--suite=<a,b>`（套件 CLI）可只跑其中若干项，便于定位单个能力。
 */
export const SUITES: Suite[] = [
  // 静态：不依赖假玩家
  envSuite,
  coreSuite,
  // （core 套件是 Core 档一致性面，--suite=core 单独跑见 tests/run.mjs core）
  serverSuite,
  taskSuite,
  timerSuite,
  utilSuite,
  fsSuite,
  assetsSuite,
  logSuite,
  netSuite,
  worldSuite,
  snapSuite,
  worldExtraSuite,
  commandSuite,
  pdcSuite,
  workerSuite,
  serviceSuite,
  bossbarSuite,
  scoreboardSuite,
  permissionSuite,
  entityExtraSuite,
  eventsSuite,   // run 阶段无工作；onJoin 注册处理器并自触发
  extraEventsSuite,
  interactSuite, // 同上
  playerExtraSuite,
  clientExtraSuite, // 客户端驱动的游戏操作（潜行/丢弃/挖掘/关窗/命令）
  benchSuite,
  blockBenchSuite, // 受套件配置控制（blockBench）
];
