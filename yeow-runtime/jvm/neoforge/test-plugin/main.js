// NeoForge 开发预览 冒烟插件（手写 JS，不依赖 yeow-api）：验证「插件加载 → 任务往返 → 事件注册」闭环。
// 日志以 [neoforge-smoke] 前缀输出，结果行 SMOKE-RESULT {...} 供宿主机侧 grep。
const send = globalThis.$send;
const log = (m) => send('log', 'INFO', { message: '[neoforge-smoke] ' + m });

// 任务帧形状与 yeow-api 的 task.ts 一致：{ params, cb?, priority?, noReply? }。
// send（即 $send）内部只做一次 JSON.stringify，因此这里必须传对象、不能再手工编码。
const task = (t, p) => send('task', t, { params: p || {} });

const report = [];
function expect(name, fn, predicate) {
    try {
        const v = fn();
        if (!predicate(v)) throw new Error('unexpected result: ' + JSON.stringify(v));
        report.push({ name, ok: true, info: JSON.stringify(v) });
    } catch (e) {
        report.push({ name, ok: false, detail: String(e && e.message ? e.message : e) });
    }
}

log('main.js loaded: ' + __plugin.name + ' v' + __plugin.version + ' (binary=' + $binary + ')');

globalThis.__yeowLoadCbs = [() => {
    log('LOAD callback fired');
    // 给服务端几个 tick 的就绪时间后再发起任务（任务在 ServerTickEvent.Post 里消费）
    setTimeout(() => {
      try {
        log('timer fired');
        expect('server.getVersion', () => task('server.getVersion'),
            (v) => typeof v === 'string' && v.length > 0);
        expect('server.getMaxPlayers', () => task('server.getMaxPlayers'),
            (v) => typeof v === 'number' && v > 0);
        expect('player.getAll', () => task('player.getAll'), (v) => Array.isArray(v));
        expect('world.getBlock', () => task('world.getBlock', { world: 'overworld', x: 0, y: 64, z: 0 }),
            (v) => v && typeof v.type === 'string' && v.type.indexOf('minecraft:') === 0);
        // 未实现的任务必须回明确的错误对象（不是静默 null / 假结果）
        expect('unimplemented-task-errors', () => task('recipe.add', { id: 'probe', type: 'crafting' }),
            (v) => v && typeof v.err === 'string' && v.err.indexOf('Not implemented on neoforge') >= 0);
        // 世界信息（26.1：gamerules 在 level.getGameRules()；高度图取 MOTION_BLOCKING）
        const snapVal = task('world.snap', { world: 'world' });
        log('world.snap = ' + JSON.stringify(snapVal && { name: snapVal.name, seed: snapVal.seed,
            rulesType: typeof snapVal.gameRules, ruleKeys: snapVal.gameRules && Object.keys(snapVal.gameRules).slice(0, 3),
            border: !!snapVal.border, environment: snapVal.environment }));
        const hb = task('world.getHighestBlockY', { world: 'world', x: 0, z: 0 });
        log('world.getHighestBlockY = ' + JSON.stringify(hb) + ' (' + typeof hb + ')');
        const gr = task('world.getGameRules', { world: 'world' });
        log('world.getGameRules = ' + JSON.stringify(Array.isArray(gr) ? gr.slice(0, 5) : gr));
        expect('world.snap', () => task('world.snap', { world: 'world' }),
            (v) => v && v.name === 'world' && typeof v.seed === 'number' && v.gameRules && typeof v.gameRules === 'object');
        expect('world.getHighestBlockY', () => task('world.getHighestBlockY', { world: 'world', x: 0, z: 0 }),
            (v) => typeof v === 'number' && v >= -64);
        expect('world.getGameRules', () => task('world.getGameRules', { world: 'world' }),
            (v) => Array.isArray(v) && v.length > 0 && v.some((r) => r === 'advanceTime'));
        expect('world.getBorder', () => task('world.getBorder', { world: 'world' }),
            (v) => v && typeof v.size === 'number' && typeof v.centerX === 'number');

        // 26.1 的世界时间（WorldClock）：证明"暂时不做的能力也有可落地路径"（不是死路）
        expect('world.getTime', () => task('world.getTime'), (v) => typeof v === 'number');
        const before = task('world.getTime');
        expect('world.setTime', () => task('world.setTime', { world: 'overworld', value: 6000 }),
            (v) => v === true);
        // 世界时间会随 tick 前进（set 之后读回 6000 + 几个 tick），因此按区间断言
        expect('world.setTime-readback', () => task('world.getTime'),
            (v) => typeof v === 'number' && v >= 6000 && v < 6200);
        log('world time before=' + before + ' after=' + task('world.getTime'));

        // ── 命令注册（协议与 Paper 一致；权限走 Yeow 自己的模型）──────────
        let compCb = null;
        const cmdCb = _registerCallback((payload) => {
            log('command previewcmd executed: ' + JSON.stringify(payload));
            if (payload.args && payload.args[0] === 'fromplayer') {
                globalThis.__playerCmdSeen = payload.label + ' ' + payload.args.join(' ');
            }
        }, { persistent: true });
        compCb = _registerCallback((data) => {
            send('task', 'command.tabComplete', {
                params: { callbackId: data._reqId || compCb, completions: ['alpha', 'beta'] }, noReply: true,
            });
        });
        expect('command.register', () => task('command.register', {
            pluginName: __plugin.name,
            commandName: 'previewcmd',
            callbackId: cmdCb,
            completerCbId: compCb,
            permission: { node: 'neoforge.preview.cmd', default: 'all' },
            description: 'Yeow NeoForge 开发预览 command',
            aliases: ['previewalias'],
        }), (v) => v === true);
        // 控制台（CONSOLE 恒允许）派发一次，验证执行链路
        expect('command.dispatch', () => task('command.dispatch', { command: 'previewcmd hello world' }),
            (v) => v === true);

        // 事件注册：无玩家时不会触发，只验证注册路径与事件桥的监听器安装
        const cb = _registerCallback((data) => {
            log('event playerJoin: ' + JSON.stringify(data));
            // 权限模型：节点默认值 all → 允许；none → 拒绝（无需 OP，也无需权限管理插件）
            task('permission.register', { node: 'neoforge.preview.all', default: 'all' });
            task('permission.register', { node: 'neoforge.preview.none', default: 'none' });
            log('hasPermission(all)=' + task('player.hasPermission', { uuid: data.player, permission: 'neoforge.preview.all' }));
            log('hasPermission(none)=' + task('player.hasPermission', { uuid: data.player, permission: 'neoforge.preview.none' }));
            log('hasPermission(unregistered)=' + task('player.hasPermission', { uuid: data.player, permission: 'neoforge.preview.unregistered' }));
            log('about to call player.performCommand');
            const pc = task('player.performCommand', { uuid: data.player, command: 'previewcmd fromplayer' });
            log('player.performCommand returned ' + JSON.stringify(pc));
            setTimeout(() => {
                log('PLAYERCMD-RESULT seen=' + JSON.stringify(globalThis.__playerCmdSeen || null));
            }, 4500);
            send('task', 'event.complete', { params: { eventId: data._eventId, mods: {} }, noReply: true });
        });
        expect('event.subscribe', () => task('event.subscribe',
            { pluginName: __plugin.name, eventType: 'playerJoin', callbackId: cb }), (v) => v === true);

        // playerQuit 也订阅上（客户端断开时验证）
        const quitCb = _registerCallback((data) => {
            log('event playerQuit: ' + JSON.stringify(data));
            send('task', 'event.complete', { params: { eventId: data._eventId, mods: {} }, noReply: true });
        });
        expect('event.subscribe(playerQuit)', () => task('event.subscribe',
            { pluginName: __plugin.name, eventType: 'playerQuit', callbackId: quitCb }), (v) => v === true);

        log('checks done: ' + report.length);
        const failed = report.filter((r) => !r.ok).length;
        const names = report.map((r) => r.name + (r.ok ? '' : '!')).join(',');
        log('SMOKE-RESULT ok=' + (report.length - failed) + ' fail=' + failed + ' names=' + names);
      } catch (e) {
        log('SMOKE-ERROR ' + String(e && e.message ? e.message : e));
      }
    }, 1500);
}];














