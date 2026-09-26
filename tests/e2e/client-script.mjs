// 假客户端「协同」脚本：在插件 POST /ready 之后驱动客户端动作，
// 并在**进程内**断言协议侧可观测的结果（与插件侧断言互补：同一行为两侧各验一次）。
//
// 时序约定（与插件 suites/interact|events 对齐）：
//   插件 onJoin → 发定向消息 + 打开自定义 Inventory → POST /ready
//   客户端：chat（触发插件改聊天消息 + 改生命值）→ Tab 补全 → 点击槽位 → 移动 → 由套件断开（触发 playerQuit）
import { color } from '../lib/theme.mjs';
import { IN } from '../lib/mc.mjs'; // 包名枚举（跨版本集中定义）

export async function runClientScript({ client, cfg, log }) {
  const results = [];
  const lg = (m) => log(`${color.dim('[e2e]')} ${color.dim('client')} ${m}`);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const check = async (name, fn) => {
    try {
      const info = await fn();
      results.push({ name: `client:${name}`, ok: true, info: info ?? undefined });
    } catch (e) {
      results.push({ name: `client:${name}`, ok: false, detail: String(e?.message ?? e) });
    }
  };
  const need = (v, msg) => { if (v === undefined) throw new Error(msg); return v; };

  // `--suite=<a,b>` 过滤时，只执行其插件侧对应套件仍在运行的那几步（否则必然误报缺失）
  const selected = Array.isArray(cfg.suites) && cfg.suites.length ? new Set(cfg.suites) : null;
  const has = (suite) => !selected || selected.has(suite);
  const skipped = [];
  const only = (suite, name, fn) => (has(suite) ? fn() : skipped.push(`client:${name}`));

  if (!client) return { results };

  // 1. 插件 onJoin 发的定向消息（缓冲回溯，绝不因时序丢失）
  await only('interact', 'systemChat', () => check('systemChat', async () => {
    const p = need(await client.waitFor(IN.systemChat, (x) => JSON.stringify(x).includes('E2E-MSG:'), 8000), 'no E2E-MSG chat received');
    lg('received plugin message');
    return `E2E-MSG (${p.positionId ?? '?'})`;
  }));

  // 2. 聊天：客户端发消息 → 插件观测到事件（插件侧断言）→ 服务端广播 → 客户端收到
  // 注：Paper 1.21.4 的 legacy AsyncPlayerChatEvent 为**只读观测**——setMessage/取消都不影响广播
  //（Adventure 聊天管线），故这里只断言广播可达，不断言改写/取消生效。
  await only('interact', 'chat-broadcast', () => check('chat-broadcast', async () => {
    client.chat('E2E-CHAT-PROBE');
    const p = need(await client.waitFor(IN.systemChat, (x) => JSON.stringify(x).includes('E2E-CHAT-PROBE'), 8000)
      || await client.waitFor(IN.playerChat, (x) => JSON.stringify(x).includes('E2E-CHAT-PROBE'), 1000),
      'chat message was not broadcast back to the client');
    return `broadcast observed (${p.positionId ?? 'playerChat'})`;
  }));

  // 3. 生命值：插件在收到聊天后把生命值设为 5，客户端应从 update_health 观测到
  await only('interact', 'health-packet', () => check('health-packet', async () => {
    const p = need(await client.waitFor(IN.health, (x) => Math.abs(Number(x.health) - 5) < 0.01, 8000), 'no update_health with health=5');
    return `health=${p.health} food=${p.food}`;
  }));

  // 4. Tab 补全：客户端请求 → 插件 completer 返回 → 客户端观测 matches
  await only('command', 'tab-complete', () => check('tab-complete', async () => {
    client.tabComplete('e2ecmd ');
    const p = need(await client.waitFor(IN.tabComplete, (x) => Array.isArray(x.matches) && x.matches.length > 0, 8000), 'no tab_complete response');
    const matches = p.matches.map((m) => String(m.match ?? m));
    if (!matches.includes('alpha')) throw new Error(`matches missing alpha: [${matches.join(', ')}]`);
    return matches.join(',');
  }));

  // 5. 自定义 Inventory：插件 onJoin 打开，客户端应观测 open_window + window_items
  await only('interact', 'inventory-open', () => check('inventory-open', async () => {
    const p = need(await client.waitFor(IN.openWindow, undefined, 15000), 'no open_window received');
    return `windowId=${p.windowId}`;
  }));

  // 6. 点击槽位（服务端应触发 InventoryClickEvent；插件侧另行断言）。
  //    窗口 stateId 随服务端同步变化，过期的 stateId 会被服务端丢弃——故用**最新 stateId** 重试几次；
  //    插件侧断言的是"点击事件到达"，重复点击不影响该断言。
  await only('interact', 'inventory-click-sent', () => check('inventory-click-sent', async () => {
    let attempts = 0;
    for (let i = 0; i < 3; i++) {
      need(await client.waitFor(IN.windowItems, undefined, 5000), 'no window_items (stateId unknown)');
      client.clickSlot(0);
      attempts++;
      await sleep(400);
    }
    return `slot 0 clicked (${attempts} attempts, latest stateId)`;
  }));

  // 7. 移动：相对服务端当前位置小步移动（大步会被"移动过快"检查忽略）；插件侧断言 PlayerMoveEvent。
  // Folia 的区域线程对移动包的消费可能滞后，故多步 + 收尾静置。
  await only('events', 'move-sent', () => check('move-sent', async () => {
    for (let i = 0; i < 8; i++) {
      client.moveBy(0.6, 0, 0.3);
      await sleep(120);
    }
    await sleep(700);
    return 'position sent (8 small steps)';
  }));

  // 8. 客户端驱动的**游戏操作**（插件侧 client-extra 套件断言相应事件载荷）：
  //    潜行切换 → 丢弃手持物 → 挖掘脚下方块（创造模式）→ 关闭窗口 → 发送 `/` 命令
  await only('client-extra', 'sneak-sent', () => check('sneak-sent', async () => {
    const id = need(client.state.entityId, 'no entityId from login (cannot send entity_action)');
    client.sneak(true); // 封装：开始潜行
    await sleep(400);
    client.sneak(false); // 封装：停止潜行
    await sleep(400);
    return 'sneak start/stop sent';
  }));


  await only('client-extra', 'interact-sent', () => check('interact-sent', async () => {
    client.useItem(0); // 手持木棍右键空挥 → PlayerInteractEvent
    await sleep(400);
    return 'use_item sent (stick)';
  }));

  await only('client-extra', 'command-sent', () => check('command-sent', async () => {
    client.command('e2ecmd hello from client'); // chat_command
    await sleep(600);
    return 'chat_command sent (expects playerCommand event + executor dispatch)';
  }));

  // 吃食物：前置由**服务端侧**准备（插件观测到 interact 后把手持物换成食物），
  // 这里等 set_slot 出现食物（确定性，不靠 sleep 猜时序），再发 use_item。
  // 不再用 `/e2ecmd eat`——1.19–1.20.4 的 chat_command 需要已签名会话，假客户端无法驱动。
  await only('client-extra', 'eat-sent', () => check('eat-sent', async () => {
    const beefId = client.itemId('minecraft:cooked_beef');
    if (beefId === null) throw new Error('minecraft-data has no id for cooked_beef on this version');
    need(await client.waitFor(IN.setSlot, (x) => Number(x?.item?.itemId) === beefId, 8000),
      `server did not equip food (no set_slot with itemId=${beefId}) — server-side precondition missing`);
    client.useItem(0);
    await sleep(2600); // 进食时长约 1.6s
    return 'ate cooked_beef (expects itemConsume + foodLevelChange)';
  }));

  await only('client-extra', 'close-window-sent', () => check('close-window-sent', async () => {
    client.closeWindow();
    await sleep(400);
    return 'close_window sent';
  }));
  await only('client-extra', 'drop-sent', () => check('drop-sent', async () => {
    // 前置由**服务端侧**准备（插件在 inventoryClose 时重新装备可丢物品）：这里等该装备的
    // set_slot 真正到达再丢弃——旧版本上"睡 400ms 就丢"会与 set_slot 竞争，手还是空的 ⇒ 丢不出东西。
    const diamondId = client.itemId('minecraft:diamond');
    if (diamondId === null) throw new Error('minecraft-data has no id for diamond on this version');
    need(await client.waitFor(IN.setSlot, (x) => Number(x?.item?.itemId) === diamondId, 8000),
      `server did not equip a droppable item (no set_slot with itemId=${diamondId}) — server-side precondition missing`);
    client.dropHeld(0); // window_click DROP 模式（1.21.4 无 player_action）
    await sleep(400);
    return 'drop held item sent (window_click mode 4)';
  }));

  await only('client-extra', 'dig-sent', () => check('dig-sent', async () => {
    const loc = client.digBelow(1);
    await sleep(500);
    return `block_dig at (${loc.x},${loc.y},${loc.z})`;
  }));

  // 最后：请插件用控制台 `tp` 传送玩家 → 确定性触发 PlayerTeleportEvent（两平台一致，
  // 不依赖 player.teleport → teleportAsync 路径的事件语义）
  await only('client-extra', 'tp-sent', () => check('tp-sent', async () => {
    client.command('e2ecmd tpme');
    await sleep(900);
    return 'console tp requested (expects PlayerTeleportEvent)';
  }));

  await sleep(600); // 收尾静置：让最后一批事件抵达插件后再断开
  if (skipped.length) lg(`skipped (suite filter): ${skipped.join(', ')}`);
  return { results };
}
