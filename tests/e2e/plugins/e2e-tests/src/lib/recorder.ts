/** 断言记录器：所有测试套件共用的结果收集与上报载荷构造。 */
export interface Result {
  name: string;
  ok: boolean;
  detail?: string;
  info?: string;
}

/** 统一的错误描述（消息 + 栈），便于定位失败断言。 */
export function detail(e: unknown): string {
  const err = e as { stack?: string; message?: string };
  const msg = err?.message ? String(err.message) : '';
  return (msg ? `${msg}\n` : '') + String(err?.stack ?? e);
}

export class Recorder {
  readonly results: Result[] = [];
  /** 需要套件侧（假客户端/日志）核验的载荷，随报告一起回传。 */
  readonly meta: Record<string, unknown> = {};

  /** 记录一条断言：fn 抛错即失败。返回值为 info。 */
  check(name: string, fn: () => string | void): void {
    try {
      const info = fn();
      this.results.push({ name, ok: true, info: info ?? undefined });
    } catch (e) {
      this.results.push({ name, ok: false, detail: detail(e) });
    }
  }

  async checkAsync(name: string, fn: () => Promise<string | void>): Promise<void> {
    try {
      const info = await fn();
      this.results.push({ name, ok: true, info: info ?? undefined });
    } catch (e) {
      this.results.push({ name, ok: false, detail: detail(e) });
    }
  }

  /** 直接记录成功/失败（事件驱动断言用）。 */
  pass(name: string, info?: string): void {
    this.results.push({ name, ok: true, info });
  }

  /**
   * 平台能力缺失时的降级记录：`ok=true` 但 info 标注 `degraded:`（与 Folia 无 TPS 时降级同一策略）。
   * 仅用于**平台确实不提供该能力**的场景；实现缺陷一律走 `fail`。
   */
  degraded(name: string, reason: string): void {
    this.results.push({ name, ok: true, info: `degraded: ${reason}` });
  }

  fail(name: string, err: unknown): void {
    this.results.push({ name, ok: false, detail: detail(err) });
  }

  /** 事件驱动断言：若某断言名从未记录，则补记一条失败（避免缺项被静默忽略）。 */
  requireRecorded(name: string, why: string): void {
    if (!this.results.some((r) => r.name === name)) this.fail(name, new Error(why));
  }

  has(name: string): boolean {
    return this.results.some((r) => r.name === name);
  }
}
