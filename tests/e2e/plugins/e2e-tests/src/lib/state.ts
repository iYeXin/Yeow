import type { Inventory, Player } from 'yeow-api';
import type { Endpoint } from './report.js';

/** 跨套件共享的可变状态（玩家/窗口/HTTP server/事件观测值）。 */
export const state = {
  /** 假玩家（onJoin 时确定）。 */
  player: null as Player | null,
  playerName: '',
  playerUuid: '',
  /** 套件上报端点（onLoad 发现）：事件处理器经 `emit(state.ep, …)` 上报协同 ack。 */
  ep: null as Endpoint | null,
  /** 自定义 Inventory（onJoin 打开，客户端点击后由插件断言事件）。 */
  inventory: null as Inventory | null,
  inventoryItemType: 'minecraft:diamond',
  /** 插件自建 HTTP server（net 套件 listen 后填入；随 /ready 上报给套件）。 */
  httpPort: 0,
  httpHits: 0,
  httpLastQuery: '',
  /** `/hang`（故意不应答）被请求的次数——套件用它确认挂起请求确实打到过插件。 */
  httpHangs: 0,
  /** 交互套件（onJoin）是否已全部完成——orchestrator 在 POST /ready 前等待它。 */
  onJoinDone: false,
  /** 事件观测值（事件处理器写入，套件断言读取）。 */
  observed: {} as Record<string, unknown>,
};
