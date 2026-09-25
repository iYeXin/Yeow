import type { Recorder } from './recorder.js';
import type { E2EConfig, Endpoint } from './report.js';

/** 套件上下文：断言记录器 + 套件下发的测试配置 + 套件上报端点。 */
export interface SuiteCtx {
  rec: Recorder;
  cfg: E2EConfig;
  ep: Endpoint;
}

/**
 * 测试套件：一个能力一个模块，按需实现三个阶段钩子。
 *
 *   run      静态阶段（POST /ready 之前）：不依赖假玩家
 *   onJoin   假玩家加入时：注册事件处理器 / 发起与客户端的协同交互
 *   finalize 协同结束（客户端断开后）——断言事件驱动的观测值
 *
 * 事件驱动的断言在事件到达时就 `rec.pass/fail`；`finalize` 负责把"从未到达"补成失败
 * （`rec.requireRecorded`），避免缺项被静默忽略。
 */
export interface Suite {
  name: string;
  run?(ctx: SuiteCtx): Promise<void> | void;
  onJoin?(ctx: SuiteCtx): Promise<void> | void;
  finalize?(ctx: SuiteCtx): Promise<void> | void;
  /** 断言依赖假玩家：无玩家时不执行 onJoin/finalize（避免把"没有客户端"记成能力缺陷）。 */
  needsPlayer?: boolean;
  /**
   * 耗时套件（基准类）：**在协同阶段之后**执行——否则会长时间占用 JS 线程，
   * 让客户端的交互（点击/补全/聊天）在超时窗口内得不到响应。
   */
  heavy?: boolean;
}
