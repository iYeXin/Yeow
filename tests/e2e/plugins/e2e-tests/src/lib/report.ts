/** 套件上报通道客户端：端点发现（e2e.json）→ 取配置 → 声明就绪 → 回传报告。 */
import { readFileSync, existsSync } from 'yeow-api';
import { request } from 'yeow-api';
import type { Result } from './recorder.js';

export interface E2EConfig {
  /** 是否运行方块基准（套件 --no-block-bench 时为 false）。 */
  blockBench: boolean;
  /** 套件期望的假玩家数量；0 表示无客户端（跳过全部玩家相关套件）。 */
  clients: number;
  mcVersion: string;
  /** 套件 `--suite=<a,b>` 的能力子集（null = 全部）。 */
  suites: string[] | null;
}

export interface Endpoint {
  port: number;
  base: string;
}

/**
 * 从插件数据目录读取套件端点（`plugins/<插件名>/e2e.json`，由平台适配器在启动前写入）。
 * 缺失返回 null——此时插件无法回传结果（套件会以 "no test report received" 失败）。
 */
export function discoverEndpoint(): Endpoint | null {
  try {
    if (!existsSync('e2e.json')) return null;
    const raw = readFileSync('e2e.json', 'utf8') as string;
    const port = Number(JSON.parse(raw).port);
    if (!Number.isInteger(port) || port <= 0) return null;
    return { port, base: `http://127.0.0.1:${port}` };
  } catch {
    return null;
  }
}

/** 取测试配置（套件决定是否跑 block bench、是否有假玩家）。 */
export async function fetchConfig(ep: Endpoint): Promise<E2EConfig> {
  const r = await request(`${ep.base}/config`, { responseEncoding: 'utf8', timeout: 5000 });
  if (typeof r.body !== 'string') throw new Error('config response is not text');
  const cfg = JSON.parse(r.body) as Partial<E2EConfig>;
  return {
    blockBench: !!cfg.blockBench,
    clients: Number(cfg.clients ?? 0),
    mcVersion: String(cfg.mcVersion ?? 'unknown'),
    suites: Array.isArray(cfg.suites) && cfg.suites.length ? cfg.suites.map(String) : null,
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

export interface ReportPayload {
  plugin: string;
  ok: number;
  fail: number;
  results: Result[];
  joined?: string[];
  bench?: unknown[];
  blocks?: unknown[];
  tps?: unknown;
  /** 经 log 通道输出的标记：套件侧在服务器输出中核验其可见性（键为日志级别）。 */
  logMarkers?: Record<string, string>;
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
