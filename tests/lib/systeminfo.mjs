// 测试平台信息（CPU 型号/物理核、内存总量与规格、OS、Node、Java）。
// 优先使用 systeminformation（含内存类型/频率），不可用时回退 node:os。
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { color, kv } from './theme.mjs';

async function loadSi() {
  try {
    const m = await import('systeminformation');
    return m.default ?? m;
  } catch {
    return null;
  }
}

const gb = (bytes) => (bytes / 1024 ** 3).toFixed(1);

/** Java 版本/厂商/可执行文件（`java -XshowSettings:properties -version`；缺失时返回 null）。 */
function collectJava() {
  const probe = spawnSync('java', ['-XshowSettings:properties', '-version'], { encoding: 'utf8' });
  if (probe.error || probe.status === null) return null;
  const text = `${probe.stdout ?? ''}\n${probe.stderr ?? ''}`;
  const prop = (name) => {
    const m = text.match(new RegExp(`^\\s*${name}\\s*=\\s*(.+)$`, 'm'));
    return m ? m[1].trim() : '';
  };
  const version = prop('java.version') || (text.match(/version "([^"]+)"/)?.[1] ?? 'unknown');
  const vendor = prop('java.vendor') || prop('java.vm.name') || '';
  const home = prop('java.home') || process.env.JAVA_HOME || '';
  return { version, vendor, home };
}

export async function collectSystemInfo() {
  const info = {
    os: `${os.type()} ${os.release()} (${os.arch()})`,
    node: process.version,
    java: collectJava(),
  };
  const si = await loadSi();
  if (si) {
    try {
      const [cpu, mem, layout] = await Promise.all([si.cpu(), si.mem(), si.memLayout()]);
      info.cpu = `${cpu.manufacturer} ${cpu.brand} (${cpu.physicalCores}c/${cpu.cores}t)`.replace(/\s+/g, ' ').trim();
      const mods = (layout || [])
        .filter((m) => m.size)
        .map((m) => `${Math.round(m.size / 1024 ** 3)}GB${m.type ? ' ' + m.type : ''}${m.clockSpeed ? '@' + m.clockSpeed + 'MHz' : ''}`)
        .join(' + ');
      info.memory = `${gb(mem.total)} GB` + (mods ? ` [${mods}]` : '');
    } catch {
      /* fall back below */
    }
  }
  if (!info.cpu) info.cpu = `${os.cpus()[0]?.model ?? 'unknown'} (${os.cpus().length}t)`;
  if (!info.memory) info.memory = `${gb(os.totalmem())} GB`;
  return info;
}

export function formatSystemInfo(info) {
  const java = info.java
    ? `${info.java.version}${info.java.vendor ? ` ${color.dim('(' + info.java.vendor + ')')}` : ''}${info.java.home ? `  ${color.dim('@')} ${info.java.home}` : ''}`
    : color.yellow('not found (JDK 21+ required for quickjs/full tiers)');
  return [
    kv('cpu', info.cpu),
    kv('ram', info.memory),
    kv('os', `${info.os}  ${color.dim('·')}  node ${info.node}`),
    kv('java', java),
  ].join('\n');
}
