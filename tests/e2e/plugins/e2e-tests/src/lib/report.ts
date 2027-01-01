/** 套件上报通道客户端：端点发现（e2e.json）→ 取配置 → 声明就绪 → 回传报告。 */
import { readFile, exists } from 'yeow-api';
import { request } from 'yeow-api';
import type { Result } from './recorder.js';

export interface E2EConfig {
  /** 平台名（`paper` / `folia`）；用于"该平台不可测"的显式跳过。 */
  platform?: string | null;
  /** 是否运行方块基准（套件 --no-block-bench 时为 false）。 */
  blockBench: boolean;
  /** 套件期望的假玩家数量；0 表示无客户端（跳过全部玩家相关套件）。 */
  clients: number;
  mcVersion: string;
  /** 套件 `--suite=<a,b>` 的能力子集（null = 全部）。 */
  suites: string[] | null;
  /** 协议号（套件按客户端版本解析）。 */
  protocol: number | null;
  /** 协议能力（套件单一事实来源的镜像；插件据此判断"该版本不可测"的步骤，不再写版本正则）。 */
  caps: ProtocolCaps;
  /**
   * 套件**已经收到过**本插件的报告 ⇒ 本次入口是套件的重载探针触发的**重新进入**。
   * 重进入时没有假玩家也不会再有客户端协同，插件据此跳过交互相关等待（否则会白等 20s）。
   */
  reentry: boolean;
}

/**
 * 协议能力（见 tests/lib/protocol.mjs 的 `capabilitiesFor`）。插件只消费其中的语义布尔/枚举，
 * 不感知协议数据来源；字段缺失时按"未知"处理（不误判为可测）。
 */
export interface ProtocolCaps {
  schema?: number;
  serverVersion?: string;
  clientVersion?: string;
  protocol?: number | null;
  /** 命令上行包形态：<1.19 为 `chat`（带 `/` 前缀），否则 `chat_command`。 */
  chatKind?: 'chat' | 'chat_command';
  /** 命令包是否携带签名字段；1.19–1.20.4 通过 last-seen ack 字段发送离线命令。 */
  chatSignature?: 'none' | 'required';
  commandAck?: 'lastSeen' | 'none';
  sneakVia?: 'entity_action' | 'player_input' | 'none';
  positionField?: 'onGround' | 'flags';
  hasPlayerInput?: boolean;
  hasPlayerLoaded?: boolean;
  useItemSequence?: boolean;
  useItemRotation?: boolean;
  blockDigSequence?: boolean;
  dropVia?: string;
  breakVia?: string;
}

export interface Endpoint {
  port: number;
  base: string;
}

/**
 * 从插件数据目录读取套件端点（`plugins/<插件名>/e2e.json`，由平台适配器在启动前写入）。
 * 缺失返回 null——此时插件无法回传结果（套件会以 "no test report received" 失败）。
 */
export async function discoverEndpoint(): Promise<Endpoint | null> {
  try {
    if (!(await exists('e2e.json'))) return null;
    const raw = await readFile('e2e.json', 'utf8') as string;
    const port = Number(JSON.parse(raw).port);
    if (!Number.isInteger(port) || port <= 0) return null;
    return { port, base: `http://127.0.0.1:${port}` };
  } catch {
    return null;
  }
}

/** 取测试配置（套件决定是否跑 block bench、是否有假玩家）。带 plugin 名以便套件判定"是否重进入"。 */
export async function fetchConfig(ep: Endpoint, plugin: string): Promise<E2EConfig> {
  const r = await request(`${ep.base}/config?plugin=${encodeURIComponent(plugin)}`, { responseEncoding: 'utf8', timeout: 5000 });
  if (typeof r.body !== 'string') throw new Error('config response is not text');
  const cfg = JSON.parse(r.body) as Partial<E2EConfig>;
  return {
    // 平台名用于显式跳过"该平台能力确实不存在"的断言（如 Folia 的全局记分板）
    platform: cfg.platform != null ? String(cfg.platform) : null,
    blockBench: !!cfg.blockBench,
    clients: Number(cfg.clients ?? 0),
    mcVersion: String(cfg.mcVersion ?? 'unknown'),
    suites: Array.isArray(cfg.suites) && cfg.suites.length ? cfg.suites.map(String) : null,
    protocol: typeof cfg.protocol === 'number' ? cfg.protocol : null,
    caps: cfg.caps && typeof cfg.caps === 'object' ? cfg.caps : {},
    reentry: !!cfg.reentry,
  };
}

/** 声明插件已就绪（可带自建 http server 端口）：套件据此启动假客户端协同脚本。 */
export async function postReady(ep: Endpoint, plugin: string, httpServerPort?: number): Promise<void> {
  await request(`${ep.base}/ready`, {
    method: 'POST',
    body: JSON.stringify({ plugin, httpServerPort: httpServerPort ?? null }),
    timeout: 5000,
  });
}

/**
 * 服务端事件 ack：插件在协同事件到达时经 POST /event 通知套件，客户端脚本据此**闭合回路**
 * （等"服务端确实观测到"再走下一步），把固定 sleep 的开环时间线换成事件驱动的闭环。
 * fire-and-forget：ack 丢失只削弱时序栅栏，不影响插件逻辑与断言。
 */
export function emit(ep: Endpoint | null, name: string, data?: unknown): void {
  if (!ep) return;
  void request(`${ep.base}/event`, {
    method: 'POST',
    body: JSON.stringify({ name, data: data ?? null }),
    timeout: 3000,
  }).catch(() => { /* ignore */ });
}

export interface ClientNextResult {
  /** 本次运行的用例名；`done` 为 true 时缺省。 */
  case?: string;
  /** 该用例是否全部通过（客户端侧）。 */
  ok?: boolean;
  /** 被跳过的步骤（不可测，如签名命令）。 */
  skipped?: string[];
  /** 队列耗尽。 */
  done?: boolean;
  error?: string;
}

/**
 * 请求测试主进程运行**下一个客户端用例**。主进程持有用例顺序并驱动假客户端
 * （用例独立、单例失败不影响后续）；插件只是"逐用例请求"。
 * 长超时：单个用例内部有多个有界等待（进食/等待 set_slot 等）。
 */
export async function clientNext(ep: Endpoint, plugin: string): Promise<ClientNextResult> {
  const r = await request(`${ep.base}/client-next`, {
    method: 'POST',
    body: JSON.stringify({ plugin }),
    responseEncoding: 'utf8',
    timeout: 120000,
  });
  if (typeof r.body !== 'string') throw new Error('client-next response is not text');
  return JSON.parse(r.body) as ClientNextResult;
}

export interface ReportPayload {
  plugin: string;
  ok: number;
  fail: number;
  results: Result[];
  joined?: string[];
  bench?: unknown[];
  blocks?: unknown[];
  tps?: unknown;
  /**
   * 经 log 通道输出的标记：套件侧在服务器输出中核验其可见性（键为日志级别）。
   * 值可为数组——同一级别可能有来自多条路径的标记（如 `log.*` API 与 `console.*` 各一条）。
   */
  logMarkers?: Record<string, string | string[]>;
  /**
   * JS 侧上报（`debug.report` type=warning）的 code：套件在服务器输出里核验
   * `[插件] JS Warning: … [<code>]` 行确实存在（验证 yeow-api 的自动检测链路）。
   */
  jsReports?: string[];
  /**
   * 套件"重载探针"的重新进入信号：一条**本插件在入口早期必定输出**的日志文本。
   * `/yeow reload` 之后套件等它再次出现来确认插件已回来（比等价地等下一次 `/ready`
   * 或 `/report` 快得多——入口中间若有等待，后者可能滞后几十秒）。
   */
  reloadMarker?: string;
}

/** 回传最终报告。失败时重试一次（避免单次网络抖动导致套件判定"无报告"）。 */
export async function postReport(ep: Endpoint, report: ReportPayload): Promise<void> {
  const body = JSON.stringify(report);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await request(`${ep.base}/report`, { method: 'POST', body, timeout: 8000 });
      if (r.status >= 200 && r.status < 300) return;
    } catch { /* retry once */ }
  }
}
