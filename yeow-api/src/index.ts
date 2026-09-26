/**
 * Yeow 插件 API。
 *
 * > ⚠️ **不要使用同步 API**（`*Sync` 方法、同步 getter/setter）。一个插件只有**一条 JS 线程**，
 * > 同步调用会阻塞它；而许多操作会触发服务端事件（例如 `teleportSync()` 触发 `PlayerTeleportEvent`），
 * > 该事件同样需要这条线程处理 ⇒ **自锁**，直到 5s 超时。**与调用位置无关**（handler、命令回调、定时器、
 * > `await` 续体、worker 消息、初始化代码皆然），**Paper 与 Folia 同样适用**。
 * > 请一律使用异步 API（`await xxx()` / 回调 / 批量接口），并在完成后归还事件。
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
