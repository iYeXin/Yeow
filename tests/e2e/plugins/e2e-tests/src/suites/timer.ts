// e2e 能力套件：timer 通道（setTimeout / clearTimeout / setInterval / clearInterval）。
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

import type { Suite } from '../lib/suite.js';

export const timerSuite: Suite = {
  name: 'timer',
  async run({ rec }) {
    // setTimeout：延迟不早于请求值，且在有界时间内到达
    await rec.checkAsync('timer-timeout', async () => {
      const t0 = performance.now();
      const elapsed = await new Promise<number>((resolve) => { setTimeout(() => resolve(performance.now() - t0), 120); });
      if (elapsed < 100) throw new Error(`fired too early: ${elapsed.toFixed(1)}ms`);
      if (elapsed > 1500) throw new Error(`fired too late: ${elapsed.toFixed(1)}ms`);
      return `${elapsed.toFixed(1)}ms (requested 120ms)`;
    });

    // clearTimeout：取消后不再触发（防僵尸定时器）
    await rec.checkAsync('timer-clear', async () => {
      let fired = false;
      const id = setTimeout(() => { fired = true; }, 150);
      clearTimeout(id);
      await sleep(450);
      if (fired) throw new Error('cleared timeout still fired');
      return 'cleared timeout did not fire';
    });

    // setInterval：周期触发；clearInterval 后必须停止（Java 侧定时任务同步取消）
    await rec.checkAsync('timer-interval', async () => {
      let n = 0;
      const id = setInterval(() => { n++; }, 60);
      await sleep(420);
      clearInterval(id);
      const stopped = n;
      await sleep(300);
      if (stopped < 2) throw new Error(`interval fired ${stopped} times (expected >= 2)`);
      if (n !== stopped) throw new Error(`interval kept firing after clearInterval (${stopped} → ${n})`);
      return `${stopped} ticks, then cleared`;
    });

    // 与同步代码/微任务的消息循环协作：setTimeout(0) 在同步段之后执行
    await rec.checkAsync('timer-order', async () => {
      const order: string[] = [];
      setTimeout(() => order.push('timeout'), 0);
      void Promise.resolve().then(() => order.push('microtask'));
      order.push('sync');
      await sleep(250);
      if (order[0] !== 'sync') throw new Error(`unexpected order: ${order.join(' → ')}`);
      if (!order.includes('timeout')) throw new Error(`timeout never ran: ${order.join(' → ')}`);
      return order.join(' → ');
    });
  },
};
