/** 断言记录器：所有测试套件共用的结果收集与上报载荷构造。 */
export interface Result {
  name: string;
  ok: boolean;
  detail?: string;
  info?: string;
  /** 本平台不可测 / 上游限制：不计入通过，也不计入失败（套件单独统计并展示）。 */
  skipped?: boolean;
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

  /**
   * 记录一条**跳过**（本平台不可测 / 上游限制）：不计入通过也不计入失败，reason 会显示在报告里。
   * 用于"能力确实不存在"的平台差异，避免把已知项混进失败里掩盖新回归。
   */
  skip(name: string, reason: string): void {
    this.results.push({ name, ok: true, skipped: true, info: reason });
  }

  /** 直接记录成功/失败（事件驱动断言用）。 */
  pass(name: string, info?: string): void {
    this.results.push({ name, ok: true, info });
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

  /**
   * 声明一条"套件侧要在服务器输出中核验"的日志标记（`[e2e-log] <LEVEL> <payload>`）。
   * 同一级别可声明多条——不同代码路径（如 `log.*` API 与 `console.*`）各占一条。
   */
  addLogMarker(level: string, payload: string): void {
    const cur = (this.meta.logMarkers as Record<string, string | string[]> | undefined) ?? {};
    const prev = cur[level];
    const list = prev === undefined ? [] : Array.isArray(prev) ? [...prev] : [prev];
    if (!list.includes(payload)) list.push(payload);
    this.meta.logMarkers = { ...cur, [level]: list };
  }

  /**
   * 声明一条"套件侧要在服务器输出中核验"的 **JS 侧上报 code**
   * （运行时打印 `[插件] JS Warning: … [<code>]` 或 `JS Error: …` 行）。
   *
   * 用于验证 yeow-api 的自动检测（`debug.report` type=warning）确实到达了运行时控制台。
   */
  expectJsReport(code: string): void {
    const cur = (this.meta.jsReports as string[] | undefined) ?? [];
    if (!cur.includes(code)) this.meta.jsReports = [...cur, code];
  }
}
