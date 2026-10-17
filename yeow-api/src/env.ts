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
  const base = (globalThis as { __env?: EnvInfo }).__env;
  if (base) return { ...base };
  // 兜底：第三方运行时未注入 `__env`（平台规范要求注入）——返回可辨识的未知值，而不是静默伪造。
  return {
    cpus: 1,
    memory: 0,
    arch: 'unknown',
    minecraftVersion: 'unknown',
    yeow: { platform: 'unknown', version: 'unknown' },
    pluginDir: 'plugins/' + (__plugin?.name || 'unknown'),
  };
}
