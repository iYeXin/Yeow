import { post, postNoReply } from './task.js';
import type { TaskOptions } from './task.js';
import { Player } from './player.js';
import type { Permission } from './permission.js';
import type { PermissionOptions } from './permission.js';
import { permissionPayload } from './permission.js';

/** 命令发送者：玩家为真正的 `Player` 对象（异步 `sendMessage` 等全部方法）；控制台为字符串 `'CONSOLE'`。 */
export type CommandSender = Player | 'CONSOLE';

export interface CommandPayload {
  readonly sender: CommandSender;
  readonly args: string[];
  readonly label: string;
}

type CompleterFn = (sender: CommandSender, args: string[]) => string[] | Promise<string[]>;
export interface ManualCompleter {
  /** 手动模式：由 `handler` 自己调用 `complete(result)` 回传补全（否则等待 1s 后按空列表回传）。 */
  manualComplete: true;
  handler: (sender: CommandSender, args: string[], complete: (result: string[]) => void) => void;
}

/** dev 模式判定（`$dev` 由运行时注入；未注入时不视为 dev）。 */
function _isDev(): boolean {
  try { return (globalThis as any).$dev === true; } catch { return false; }
}

export interface CommandOptions {
  description?: string;
  usage?: string;
  /**
   * 权限节点：字符串（兼容）或权限节点对象 `{ node, default }`（或 `registerPermission` 返回值）。
   * 节点注册进 Bukkit 权限系统（权限插件/ permissions.yml 可管理）；**执行时检查**——
   * `permissionCheck` 事件结果优先，无处理时回退 Bukkit `hasPermission`。未声明则所有人可执行。
   */
  permission?: string | Permission | PermissionOptions;
  aliases?: string[];
  executor: (payload: CommandPayload) => void;
  completer?: CompleterFn | ManualCompleter;
}

export async function registerCommand(name: string, options: CommandOptions, taskOptions?: TaskOptions): Promise<void> {
  const executor = options.executor;
  const completer = options.completer;
  const pluginName = __plugin?.name || 'unknown';

  /** 原始 sender（{name, uuid, isPlayer}）→ 真正的 Player 或 'CONSOLE'。 */
  function adaptSender(raw: any): CommandSender {
    // 载荷**已经带 name/uuid**：直接构造 Player（零往返）。此前为此调用 `Player.getSync`
    // 只为拿一个对象——它会把 JS 线程阻塞在游戏线程往返上，且命令线程往往正处在
    // 事件/补全的等待窗口里（最不该停的地方）。
    if (raw?.isPlayer) return new Player(raw.uuid, raw.name);
    return 'CONSOLE';
  }

  const cbId = _registerCallback((payload: CommandPayload) => {
    (payload as any).sender = adaptSender(payload.sender);
    // 返回 executor 的结果：async executor 的 rejection 因此进入回调包装的 reportError
    return executor(payload);
  }, { persistent: true });

  let compCbId = '';
  if (completer) {
    let manualComplete = false;
    let promisedWarned = false;
    let completerFn: Function;
    if (typeof completer === 'object' && (completer as any).manualComplete) {
      manualComplete = true;
      completerFn = (completer as any).handler;
    } else {
      completerFn = completer as CompleterFn;
    }

    // 释放补全（回传**本次请求**的 id）。运行时为每次补全请求生成独立 `_reqId`
    //（注册时的 compCbId 是每条命令一个的持久 id，用它作等待键会让并发 Tab 请求互相覆盖）；
    // 未下发 `_reqId`（旧运行时）时回退到 compCbId。
    // 无回执（noReply）：与 event.complete 同理——补全结果由桥自旋取走，JS 线程不必等待。
    const releaseTab = (completions: string[], reqId?: string) => {
      postNoReply('command.tabComplete', { callbackId: reqId ?? compCbId, completions });
    };
    compCbId = _registerCallback((data: any) => {
      const reqId = typeof data?._reqId === 'string' ? data._reqId : undefined;
      try {
        const sender = adaptSender(data.sender);
        if (manualComplete) {
          completerFn(sender, data.args, (result: string[]) => releaseTab(result, reqId));
        } else {
          const result = completerFn(sender, data.args);
          if (result && typeof result.then === 'function') {
            // 自动模式不等待 Promise（与事件处理一致）：收到 Promise 视为无补全，
            // 立即释放（空补全）；异步补全请使用手动模式 complete(res)。
            // dev 模式下每个命令只告警一次——否则每次按 Tab 都会刷一条。
            if (!promisedWarned && _isDev()) {
              promisedWarned = true;
              console.warn(
                `[yeow] 命令 "${name}" 的 completer 在自动模式下返回了 Promise：补全不会被等待，本次已回空。` +
                '需要异步补全请改用 { manualComplete: true, handler(sender, args, complete) }，' +
                '并在 1 秒内调用 complete(result)。',
              );
            }
            releaseTab([], reqId);
          } else {
            releaseTab(result || [], reqId);
          }
        }
      } catch (_e) {
        releaseTab([], reqId);
      }
    }, { persistent: true });
  }

  // 注册是**异步控制请求**（回调 id 已在本地注册、请求在本调用内发出）：
  // 返回的 Promise 在运行时登记完成后 resolve——需要"命令可用后再继续"时 `await` 它。
  await post('command.register', {
    pluginName,
    commandName: name,
    callbackId: String(cbId),
    completerCbId: compCbId,
    description: options.description,
    usage: options.usage,
    permission: options.permission ? permissionPayload(options.permission) : undefined,
    aliases: options.aliases,
  }, taskOptions);
}

/**
 * 命令命名空间：目前只有 `command.register`。
 *
 * 与顶层导出 {@link registerCommand} 是**同一个函数**，两种写法等价。
 */
export const command = {
  register: registerCommand,
};
