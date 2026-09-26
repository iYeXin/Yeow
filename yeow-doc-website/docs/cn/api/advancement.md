# Advancement API

> ⚠️ **不要使用 `*Sync` 方法**：同步调用会阻塞插件唯一的 JS 线程，而它**自己触发的事件**必须由这条线程处理 ⇒ 自锁到 5s 超时（Paper/Folia 皆然，与调用位置无关）。见 [事件重入死锁](../advanced/events.md#事件重入死锁)。

进度（成就）授予、撤销和查询。作用于 **`Player` 实例方法**。

```js
const player = await Player.get('Notch');
await player.grantAdvancement('minecraft:story/mine_stone');
```

## 方法（Player 实例方法）

```js
// 授予进度所有条件
await player.grantAdvancement('minecraft:story/mine_stone');
await player.grantAdvancementSync('minecraft:story/mine_stone');

// 撤销进度
await player.revokeAdvancement('minecraft:story/mine_stone');

// 授予/撤销特定条件
await player.awardCriteria('minecraft:story/root', 'crafting_table');
await player.revokeCriteria('minecraft:story/root', 'crafting_table');

// 查询进度
const prog = await player.getAdvancementProgress('minecraft:story/root');
// → { awardedCriteria: ["crafting_table"], remainingCriteria: [] }
```

## Key 格式

进度使用命名空间 key：`minecraft:story/root`、`minecraft:nether/root` 等。

## 示例

```js
const player = await Player.get('Notch');

// 授予"石器时代"进度
await player.grantAdvancement('minecraft:story/mine_stone');

// 检查完成情况
const p = await player.getAdvancementProgress('minecraft:story/root');
if (p && p.remainingCriteria.length === 0) {
    console.log('Root advancement complete!');
}
```
