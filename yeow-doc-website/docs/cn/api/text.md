# 文本与 MiniMessage

Yeow 的**富文本入口**（聊天消息、ActionBar、标题、Tab 头/尾、广播、BossBar 标题、计分板显示名/前缀、自定义 Inventory 标题、物品显示名/lore、`serverPing` 的 motd 等）统一经 **MiniMessage** 解析——**MiniMessage 优先，回退 legacy § 格式**。\n\n> **纯文本字段**：`player.getDisplayName`/`setDisplayName`、`entity.getCustomName`/`setCustomName`、`player.kick` 的原因、`server.setMotd` 等以原始字符串传输的字段**不解析 MiniMessage**（按平台 legacy 语义处理）。这些字段不要塞 MiniMessage 标签；核心规范的富文本保证只覆盖上面列出的入口。

> MiniMessage 是 Adventure（Paper 的文本库）的标记语言，支持颜色、装饰、点击/悬停事件等。语法参考：[Paper 官方 MiniMessage 文档](https://docs.papermc.io/adventure/minimessage/)。

```js
// 聊天消息（MiniMessage 标记）
await player.sendMessage('<red>你死了！</red> <click:run_command:/back><aqua><u>/back</u></aqua></click>');

// 广播
await broadcast('<gradient:red:gold>服务器公告</gradient>');

// MOTD（serverPing 回写）
eventOn('serverPing', () => ({ motd: '<green>第一行</green><newline><aqua>第二行</aqua>' }));
```

## 转义规则

Yeow 将文本视为 **MiniMessage 字面量**——解析完全遵循 [MiniMessage 规范](https://docs.papermc.io/adventure/minimessage/)：`\` 只转义标签字符（`\\` → 字面 `\`、`\<` → 字面 `<`），**`\n` 等不是 MiniMessage 转义，按字面处理**。同时确保**真实控制字符**（真实换行/tab 等）在转换中不消失：

| 输入                            | 结果                                                              |
| ------------------------------- | ----------------------------------------------------------------- |
| 真实换行（换行字符本身）        | **真实换行**（不消失）                                            |
| MiniMessage `<newline>` 标签    | **真实换行**                                                      |
| 字面 `\n`（反斜杠 + n，两字符） | **字面保留**（MiniMessage 不转义 `\n`）                           |
| `\\`（两个反斜杠）              | 字面 `\`（MiniMessage 转义）                                      |
| `\<`（反斜杠 + 小于号）         | 字面 `<`（MiniMessage 转义，如 `\<red>` 显示 `<red>` 不解析颜色） |
| 真实 tab                        | 真实 tab（不消失）                                                |

要点：

- **表达换行**：用**真实换行**或 MiniMessage 的 `<newline>` 标签
- **不要依赖 `\n`（两字符）变换行**——它是字面文本
- 真实控制字符（换行/tab/回车等）经转换管线全程保留，不会消失
- JSON 解析器已经自动进行了转义（JSON.parse('{"t":"a\nb"}') 会解析 \n 为真正的换行符）
- `§` 颜色码仅在 legacy 回退路径生效

### 需要字面 `\n` 变真实换行时

如果插件**允许用户书写字面 `\n` 表达换行**（如从 motds.txt 中读得的文本），插件需自行转换：

```js
const motd = userText.replace(/\\n/g, '\n');   // 字面 \n → 真实换行
```

即：把"用户输入的转义约定"翻译成 Yeow 的真实换行语义。

## Message 对象（可翻译组件）

涉及文本的载荷支持 **Message 对象**——可翻译组件（客户端按语言本地化）或纯文本：

```js
// 可翻译组件：Minecraft 翻译键 + 参数 + 纯文本兜底（key 与 text 可同时存在）
{ key: 'death.attack.player', args: ['Steve', 'Zombie'], text: '§cSteve 被 Zombie 杀死了' }

// 纯文本（MiniMessage/legacy 解析）
{ text: '<red>你死了</red>' }
```

| 字段   | 类型                            | 说明                                                               |
| ------ | ------------------------------- | ------------------------------------------------------------------ |
| `key`  | string                          | Minecraft 翻译键（如 `death.attack.player`）；存在时构造可翻译组件 |
| `args` | (string \| number \| Message)[] | 翻译参数（可选，可嵌套 Message）                                   |
| `text` | string                          | 纯文本兜底（MiniMessage/legacy 解析）                              |

- `key` 与 `text` **同时存在**：`key` 用于客户端本地化，`text` 为纯文本兜底（如跨实现转发时）
- 纯字符串等价于 `{ text: "<string>" }`
- 发送消息 API（`player.sendMessage`、`player.sendActionBar`、`broadcast`）均接受
- 事件侧：`playerDeath` 的 `deathMessage` 为 Message 对象（`{key, args, text}` 或 `{text}`）；`playerAdvancementDone` 的 `title`/`description` 为 Message 对象（原版进度标题/描述为可翻译组件）

```js
// 死亡消息本地化转发——Message 对象直接透传（key 本地化 + text 兜底）
eventOn('playerDeath', (e) => {
    broadcast(e.deathMessage);
});

// 进度达成提示（title/description 可能为可翻译组件）
eventSubscribe('playerAdvancementDone', (e) => {
    broadcast(e.title ?? e.description);
});
```

## 三档支持与降级

文本渲染也按 [三档规范](../specifications/tiers.md) 分档（插件视角摘要见 [跨平台兼容与三档规范](compatibility.md)）：

| 档位 | 能力 | 插件可假设 |
| --- | --- | --- |
| **核心（Core）** | 转义规则；16 个命名颜色 + `<#rrggbb>` / `<color:...>`；`<bold>/<b>`、`<italic>/<i>`、`<underlined>/<u>`、`<strikethrough>/<st>`、`<obfuscated>/<obf>`、`<reset>`、`<newline>`；标签嵌套；`Message` 的 `{ text }` 纯文本兜底 | 任何运行时都接受并消费核心子集标签；**受支持的标签不会以原始 `<...>` 文本显示给玩家**。样式效果可以降级（例如不支持渐变时退化为最近颜色/内部文本）；未识别的自定义标签按平台解析器处理（可能按字面输出），插件不应依赖其被消费 |
| **标准（Standard）** | 近乎完整的 MiniMessage：`<gradient>`、`<rainbow>`、`<click>`、`<hover>`、`<insert>`、`<keybind>`、`<translatable>`、`<font>`、`<transition>`、注释等；`Message` 的 `{ key, args }` 本地化展开 | 主流运行时可用；少数边缘标签可能有差异。`Message` 的 `key/args` 属标准档（核心档只保证 `text` 兜底） |
| **扩展（Extension）** | 依赖实时数据/平台能力的标签：`<score>`、`<nbt>`、`<selector>`、动态 `<hover:show_item/show_entity>` 等 | 必须先探测（`supports()` 无法逐标签判断；以平台文档为准）并提供降级 |

> 提示：可移植插件优先只用核心子集；确实需要渐变/点击等效果时，按标准档预期使用，并确保在效果缺失时文本仍然可读。
> `Message` 对象里同时带 `key` 与 `text` 时，即使某个运行时不做本地化，也仍有 `text` 作为兜底。
