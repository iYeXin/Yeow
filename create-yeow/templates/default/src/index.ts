import {
  onInit, onLoad, onUnload, registerCommand, command, eventOn, eventSubscribe,
  Location, log,
} from 'yeow-api';
import type { PlayerDeathEvent } from 'yeow-api';

onInit(() => { log.info('Init'); });
onLoad(() => { log.info('Ready'); });

// onLoad 里的注册是**异步控制请求**：`registerCommand` 返回 Promise，await 它才能保证
// "onLoad 返回时命令已生效"（不 await 也可以——注册会在同一 tick 内落地）。
onLoad(async () => {
  // ── /back: 返回死亡位置 ──
  eventSubscribe('playerDeath', async (e: PlayerDeathEvent) => {
    // 只读快照：一次往返取回位置/世界等常用字段，之后全是本地读取
    const s = await e.player.snap();
    const loc = s.location;
    // PDC 自动 JSON 序列化：直接存取对象（无需手写 JSON.stringify/parse）
    await e.player.setPdc('back.deathLocation', { x: loc.x, y: loc.y, z: loc.z, world: loc.world || s.world });
    await e.player.sendMessage(
      '<red>You died!</red> <gray>Use</gray> <click:run_command:/back><aqua><u>/back</u></aqua></click> <gray>to return</gray>',
    );
  });

  await registerCommand('back', {
    description: 'Teleport to your death location',
    permission: { node: 'back.use', default: 'all' },   // 声明权限节点：普通玩家默认可用，服主可经权限插件管理
    executor: async (p) => {
      if (p.sender === 'CONSOLE') return;
      const player = p.sender;                           // 已确认非 CONSOLE → Player
      const loc = await player.getPdc<{ x: number; y: number; z: number; world: string }>('back.deathLocation');
      if (!loc) return player.sendMessage('<red>No death location recorded</red>');

      await player.teleport(new Location(loc.x, loc.y, loc.z, 0, 0, loc.world));
      await player.sendMessage('<green>Teleported to death location</green>');
    },
  });

  // ── /ping（命名空间写法：command.register 与 registerCommand 是同一个函数）──
  await command.register('ping', {
    permission: { node: 'ping.use', default: 'all' },
    executor: async (p) => {
      if (p.sender === 'CONSOLE') { log.info('Ping: console'); return; }
      const player = p.sender;                           // Player
      const ping = await player.getPing();
      await player.sendMessage(`Ping: ${ping}ms`);
    },
  });

  // ── 事件 ──
  eventSubscribe('playerJoin', async (e) => {
    // 事件载荷只有 uuid（协议不内联玩家名）：取名要 await
    log.info(`${await e.player.getName()} joined`);
  });

  // 需要**修改事件**时用 eventOn：运行时等待 handler 处理完，`e.cancelled = true` 生效
  eventOn('blockBreak', (e) => {
    if (e.block === 'minecraft:bedrock') e.cancelled = true;
  });
});

onUnload(() => {
  log.info('Unloaded');
});
