import { getEnv } from 'yeow-api';

/** 当前平台名（env 通道；异常时返回 'unknown'）。惰性求值——模块加载期不调用 $send。 */
export function platform(): string {
  try {
    return getEnv().yeow.platform;
  } catch {
    return 'unknown';
  }
}

export function isFolia(): boolean {
  return platform() === 'folia';
}
