import { post, postNoReply } from './task.js';
import type { TaskOptions } from './task.js';

/** 权限节点默认值：'all' = 所有人默认拥有；'op' = 仅 op（默认）；'none' = 需授权。 */
export type PermissionDefault = 'all' | 'op' | 'none';

export interface PermissionOptions {
  /** 权限节点（如 `myplugin.home`）。 */
  node: string;
  /** 默认值（默认 'op'）。 */
  default?: PermissionDefault;
}

/** 权限节点对象（注册后返回）。 */
export interface Permission {
  node: string;
  default: PermissionDefault;
}

let _registered: Record<string, Permission> = {};

/**
 * 注册权限节点（幂等）：节点注册进 Bukkit 权限系统——Paper 平台可通过
 * `permissions.yml` 静态声明或 LuckPerms 等权限管理插件管理。
 *
 * 粒度较粗（只声明默认值）；Yeow 生态内可由权限管理插件通过 `permissionCheck`
 * 事件实现任意逻辑的权限管理。
 *
 * **异步**：返回的 Promise 在运行时登记完成后 resolve。注册是控制请求、不阻塞 JS 线程；
 * 需要"注册完成后再注册命令"时 `await` 它即可（顺序因此是确定的）。
 */
export async function registerPermission(options: PermissionOptions, taskOptions?: TaskOptions): Promise<Permission> {
  const node = options?.node;
  if (!node || typeof node !== 'string' || node.trim() === '') {
    throw new Error('registerPermission: node is required');
  }
  const def: PermissionDefault = options.default || 'op';
  if (!_registered[node]) {
    await post('permission.register', { node, default: def }, taskOptions);
    _registered[node] = { node, default: def };
  }
  return _registered[node];
}

/** 权限节点对象 → 请求载荷（{ node, default }）；字符串包装为对象（default 默认 'op'）——Java 侧不做兼容。 */
export function permissionPayload(perm: string | Permission | PermissionOptions): { node: string; default: PermissionDefault } {
  if (typeof perm === 'string') return { node: perm, default: 'op' };
  return { node: perm.node, default: perm.default || 'op' };
}

// ── 权限检查（Yeow 生态，**不是事件**） ────────────────────────────

/**
 * 一次权限检查请求（**仅 Yeow 生态内**触发：`player.hasPermission` 任务、Yeow 注册命令的执行检查）。
 * 其他 Java 插件的 hasPermission / 命令执行不经过这里。
 */
export interface PermissionCheck {
  /** 检查对象：玩家 UUID 或 `"CONSOLE"`。 */
  readonly target: string;
  /** 权限节点（如 `myplugin.home`）。 */
  readonly node: string;
  /** 权限对象（含节点默认值，来自 `registerPermission` 或命令声明）。 */
  readonly permission: { node: string; default?: string };
}

/** 检查结果：`true`/`false`、`{ allowed }`，或 `undefined` = 未处理（回退 Bukkit hasPermission）。 */
export type PermissionCheckResult = boolean | { allowed?: boolean } | void;

export type PermissionCheckHandler = (
  check: PermissionCheck,
) => PermissionCheckResult | Promise<PermissionCheckResult>;

/** 权限检查订阅句柄：调用它退订；`ready` 在运行时登记完成后 resolve。 */
export type PermissionCheckSubscription = (() => void) & { readonly ready: Promise<void> };

/**
 * 注册**权限检查器**（Yeow 生态权限管理插件用）。
 *
 * 与事件不同，权限检查是**请求/响应**：运行时把 {@link PermissionCheck} 投递过来并**等待回答**
 * （默认 5s 超时）。handler **可以是 async**——返回 Promise 时运行时等它 settle 后再取结果
 *（`await` 期间的游戏调用由等待方排空调度器执行，因此可以正常完成后端查询）。
 *
 * - 返回 `true`/`false` 或 `{ allowed }` 即生效（也可是 Promise）；返回 `undefined` 表示未处理（回退 Bukkit）。
 * - 多个检查器都回答时**以最后一个回答的为准**（不保证顺序）。
 *
 * ⚠ **一般插件不要注册**：每次 Yeow 权限检查都会被询问，且等待期间主线程自旋——
 * 这套接口是**专门留给权限管理插件**的（角色/白名单/限时 VIP 等）。业务权限请直接
 * `player.hasPermission(node)` + `registerPermission`。
 * ⚠ handler 内调用 `player.hasPermission` 会再次触发检查——**可能无限循环**，请避免。
 *
 * @example
 * onPermissionCheck((check) => {
 *   if (check.node === 'myplugin.home' && isVip(check.target)) return { allowed: true };
 *   // 不返回 → 回退 Bukkit hasPermission
 * });
 */
export function onPermissionCheck(handler: PermissionCheckHandler, taskOptions?: TaskOptions): PermissionCheckSubscription {
  const pluginName = __plugin?.name || 'unknown';
  const cbId = _registerCallback((data: Record<string, unknown>) => {
    const checkId = data?._checkId as string | undefined;

    // 只回答一次：同步返回直接回；返回 Promise 时等它 settle 再回（运行时一直等到超时）。
    const complete = (value: PermissionCheckResult): void => {
      let allowed: boolean | undefined;
      if (typeof value === 'boolean') allowed = value;
      else if (value && typeof value === 'object' && typeof (value as { allowed?: boolean }).allowed === 'boolean') {
        allowed = (value as { allowed: boolean }).allowed;
      }
      if (!checkId) return;
      try {
        postNoReply('permission.complete', { checkId, allowed });
      } catch { /* 运行时已卸载：检查由超时兜底 */ }
    };

    try {
      const r = handler({
        target: data.target as string,
        node: data.node as string,
        permission: data.permission as { node: string; default?: string },
      });
      if (r && typeof (r as Promise<PermissionCheckResult>).then === 'function') {
        (r as Promise<PermissionCheckResult>).then(complete, (e) => {
          // 异步 handler 抛错：如实记录并回答"未处理"（回退 Bukkit），而不是让检查等到超时
          reportError(e);
          complete(undefined);
        });
      } else {
        complete(r as PermissionCheckResult);
      }
    } catch (e) {
      reportError(e);
      complete(undefined);
    }
  }, { persistent: true });

  const ready: Promise<void> = post('permission.subscribeCheck', { pluginName, callbackId: String(cbId) }, taskOptions)
    .then(() => undefined)
    .catch((e) => { reportError(e); });

  const sub = (() => {
    _unregisterCallback(cbId);
    void post('permission.unsubscribeCheck', { pluginName }).catch(reportError);
  }) as PermissionCheckSubscription;
  Object.defineProperty(sub, 'ready', { value: ready, enumerable: false });
  return sub;
}
