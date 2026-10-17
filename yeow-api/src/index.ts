/**
 * Yeow 插件 API。
 *
 * > **API 全部异步**：没有 `*Sync` 方法，也没有同步属性读写。一个插件只有**一条 JS 线程**，
 * > 同步调用会阻塞它——而它自己触发的事件正需要这条线程处理 ⇒ 自锁到超时。
 * >
 * > 读取多个字段时用**只读快照**（`await player.snap()` / `entity.snap()` / `world.snap()`）：
 * > 一次往返拿全，之后全是本地读取；单个字段用对应的 `getXxx()`。
 */
/**
 * Yeow API 入口。
 *
 * 全部具名导出来自 `core.ts`（与历史导出面完全一致）；默认导出 `Yeow` 为
 * 聚合全部具名导出的**大对象**——不推荐使用：默认导入会破坏 tree-shaking，
 * 显著增大插件体积，仅适用于简化动态执行含任意逻辑的代码。请按需命名导入。
 */
export * from './core.js';

import * as api from './core.js';

const Yeow = { ...api };

export default Yeow;
export { Yeow };
