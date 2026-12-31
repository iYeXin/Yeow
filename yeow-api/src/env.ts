import { CORE_EVENTS, CORE_FORMATS, CORE_TASKS, CORE_TEXT, CORE_VALUES } from './spec-core.js';

/** 规范档位：`none` 表示连 Core 都未完整实现；其余为最高连续「已实现」档位。 */
export type SpecTier = 'none' | 'core' | 'standard' | 'extension';

/** 条目支持度：`full` 完整实现；`approx` 已实现但存在已声明的近似；`none` 未实现。 */
export type SupportLevel = 'full' | 'approx' | 'none';

/** 逐项能力表：key 为任务类型 / 事件键 / 文本标签能力 / 格式 / 值域 id，未出现的条目视为 `none`。 */
export interface RuntimeCapabilities {
  tasks: Record<string, SupportLevel>;
  events: Record<string, SupportLevel>;
  /** 文本能力（`spec-tiers.json` 的 text 分档：bold / gradient / message-key-localization …）。 */
  text?: Record<string, SupportLevel>;
  /** 格式能力（`spec-tiers.json` 的 formats 分档：item-meta-full / chunk-snapshot …）。 */
  formats?: Record<string, SupportLevel>;
  /** 值域能力（`spec-tiers.json` 的 values 分档：game-rules / sound …）。 */
  values?: Record<string, SupportLevel>;
}

/** 运行时环境信息（`getEnv()` 的返回值）。 */
export interface EnvInfo {
  /** CPU 逻辑核心数（加载时快照）。 */
  cpus: number;
  /** JVM 总内存（字节，加载时快照）。 */
  memory: number;
  /** 系统架构（如 `windows-x64` / `linux-x64` / `linux-arm64`）。 */
  arch: string;
  /** Minecraft 版本（如 `1.21.4`）。 */
  minecraftVersion: string;
  /** 运行时信息。 */
  yeow: { platform: string; version: string };
  /** 插件数据目录路径（如 `plugins/my-plugin`；Worker 中为主插件目录）。 */
  pluginDir: string;
  /**
   * 三档规范能力（见平台规范「三档规范」）。
   *
   * `level` 为运行时宣示的最高连续「已实现」档位；逐项 `full/approx/none` 在 `capabilities` 中。
   * 旧运行时未注入该字段时按 Core-only 兜底（`level: 'core'`）。
   */
  spec: { level: SpecTier };
  /** 逐项支持度：`supports('task:<type>')` / `supports('event:<key>')` 查询的是同一份数据。 */
  capabilities: RuntimeCapabilities;
}

/**
 * 获取运行时环境信息（**纯本地读取**，无往返）。
 *
 * 字段来自运行时在加载时注入的 `__env` 快照。该函数不再是"发请求拿返回值"的 API——
 * 这也是整个插件 API 只依赖 `$send` **发送**语义的一环。
 *
 * > 需要时间戳请直接用 `Date.now()` / `performance.now()`；环境信息里不再混入时间字段。
 */
export function getEnv(): EnvInfo {
  const base = (globalThis as { __env?: Partial<EnvInfo> }).__env;
  if (base) {
    return {
      ...base,
      spec: base.spec ?? { level: 'core' },
      capabilities: base.capabilities ?? { tasks: {}, events: {} },
    } as EnvInfo;
  }
  // 兜底：第三方运行时未注入 `__env`（平台规范要求注入）——返回可辨识的未知值，而不是静默伪造。
  return {
    cpus: 1,
    memory: 0,
    arch: 'unknown',
    minecraftVersion: 'unknown',
    yeow: { platform: 'unknown', version: 'unknown' },
    pluginDir: 'plugins/' + (__plugin?.name || 'unknown'),
    spec: { level: 'core' },
    capabilities: { tasks: {}, events: {} },
  };
}

/**
 * 查询某个任务/事件/文本特性/格式/值域在**当前运行时**的支持度。
 *
 * 用法：
 * - `supports('task:player.setPlayerListName')`
 * - `supports('event:playerMove')`
 * - `supports('text:gradient')` / `supports('text:message-key-localization')`
 * - `supports('format:item-meta-full')` / `supports('format:chunk-snapshot')`
 * - `supports('value:game-rules')` / `supports('value:sound')`
 *
 * - 运行时上报了 `capabilities`：返回逐项 `full` / `approx` / `none`（未列出的条目 = `none`）。
 * - 旧运行时（未注入 `capabilities`）：按 **Core-only** 兜底——仅 Core 档条目返回
 *   `full`，其余 `none`。因此插件可以始终用 `supports()` 做能力探测，无需自己判断运行时版本。
 */
export function supports(id: string): SupportLevel {
  const sep = id.indexOf(':');
  if (sep <= 0) return 'none';
  const kind = id.slice(0, sep);
  const key = id.slice(sep + 1);
  const env = (globalThis as { __env?: Partial<EnvInfo> }).__env;
  const caps = env?.capabilities;
  if (caps) {
    if (kind === 'task') return caps.tasks?.[key] ?? 'none';
    if (kind === 'event') return caps.events?.[key] ?? 'none';
    if (kind === 'text') return caps.text?.[key] ?? 'none';
    if (kind === 'format' || kind === 'formats') return caps.formats?.[key] ?? 'none';
    if (kind === 'value' || kind === 'values') return caps.values?.[key] ?? 'none';
    return 'none';
  }
  // 旧运行时：Core-only。
  if (kind === 'task') return CORE_TASKS.includes(key) ? 'full' : 'none';
  if (kind === 'event') return CORE_EVENTS.includes(key) ? 'full' : 'none';
  if (kind === 'text') return CORE_TEXT.includes(key) ? 'full' : 'none';
  if (kind === 'format' || kind === 'formats') return CORE_FORMATS.includes(key) ? 'full' : 'none';
  if (kind === 'value' || kind === 'values') return CORE_VALUES.includes(key) ? 'full' : 'none';
  return 'none';
}
