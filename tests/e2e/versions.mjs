// 多版本测试矩阵声明 —— **单一事实来源**。
//
// 每条声明：
//   mc         Minecraft 版本（同时作为适配器的 --mc-version）
//   java       该版本服务器所需的 JDK 主版本（Paper 1.18–1.20 需 17；1.21+ 需 21）
//   platforms  该版本要跑的适配器（Folia 仅覆盖存在构建的版本；无构建时如实标注，不静默跳过）
//   note       已知差异备注（仅文档/诊断用途，**不参与判定**）
//
// 约定：版本差异不在这里做特判来"放过"失败；这里只声明"跑什么、用什么 JDK"，
// 真实兼容性问题由测试如实暴露（见 AGENTS.md 的迭代同步要求）。
import { createRequire } from 'node:module';
import { existsSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const require = createRequire(import.meta.url);

export const MATRIX = [
  { mc: '1.18.2', java: 21, platforms: ['paper'], knownUnsupported: '部分可用：基础任务正常（minimal 全绿），但 Scoreboard/Entity/Potion 等任务类无法被该版重映射器处理（Java 21 class 65），且存在 API 形态差异（InventoryView、Registry.EFFECT）', note: '运行时为 Java 21 编译（class 65）：服务器必须跑 JDK 21，JDK 17 会 UnsupportedClassVersionError；客户端命令走 chat（无 chat_command）' },
  { mc: '1.19.4', java: 21, platforms: ['paper', 'folia'], knownUnsupported: '部分可用：基础任务正常（minimal 全绿），但 Scoreboard/Entity/Potion 等任务类无法被该版重映射器处理（Java 21 class 65），且存在 API 形态差异（InventoryView、Registry.EFFECT）', note: '服务器需 JDK 21（运行时 class 65）' },
  { mc: '1.20.4', java: 21, platforms: ['paper', 'folia'], knownUnsupported: '部分可用：基础任务正常（minimal 全绿），但 Scoreboard/Entity/Potion 等任务类无法被该版重映射器处理（Java 21 class 65），且存在 API 形态差异（InventoryView、Registry.EFFECT）', note: '服务器需 JDK 21（运行时 class 65）' },
  { mc: '1.21.1', java: 21, platforms: ['paper', 'folia'] },
  { mc: '1.21.4', java: 21, platforms: ['paper', 'folia'] },
  { mc: '1.21.8', java: 21, platforms: ['paper', 'folia'] },
  { mc: '26.1', java: 21, platforms: ['paper'], note: '新版版本号命名（协议 775）' },
  { mc: '26.2', java: 21, platforms: ['paper'], note: '新版版本号命名；客户端协议数据可能尚未发布' },
];

/** 默认版本（未显式指定 --mc-version / --mc-versions 时）。 */
export const DEFAULT_MC = '1.21.4';

/** 取某版本声明（未知版本返回 null）。 */
export function versionInfo(mc) {
  return MATRIX.find((v) => v.mc === mc) ?? null;
}

/** 该版本服务器所需的 JDK 主版本（未知版本回落到 21）。 */
export function javaFor(mc) {
  return versionInfo(mc)?.java ?? 21;
}

/** 假客户端协议数据是否可用（由 minecraft-data 决定；不可用即**如实报告**，不伪造通过）。 */
export function clientDataAvailable(mc) {
  try {
    return !!require('minecraft-data')(mc);
  } catch {
    return false;
  }
}

/** 协议号（客户端数据可用时）。 */
export function protocolOf(mc) {
  try {
    return require('minecraft-data')(mc)?.version?.version ?? null;
  } catch {
    return null;
  }
}

/**
 * 解析版本选择：
 *   undefined            → [DEFAULT_MC]
 *   'a,b,c'              → 按参数顺序（去重）
 *   'matrix' / 'all'     → 矩阵全部版本
 */
export function selectVersions(spec) {
  if (!spec) return [DEFAULT_MC];
  if (spec === 'matrix' || spec === 'all') return MATRIX.map((v) => v.mc);
  return [...new Set(spec.split(',').map((s) => s.trim()).filter(Boolean))];
}

/**
 * 为某版本解析可用的 JDK 目录（矩阵的 java 声明 → 本机实际路径）。
 * 查找顺序：JAVA_HOME（若主版本匹配）→ 便携目录 %LOCALAPPDATA%\\Yeow\\tools\\jdk-<major>* →
 * 常见安装位置（Eclipse Adoptium / Java）。找不到返回 null（调用方据此**明确标注缺 JDK**，不静默降级）。
 */
/**
 * 为某版本解析可用的 JDK 目录（矩阵的 java 声明 → 本机实际路径）。
 * 顺序：JAVA_HOME（主版本匹配）→ 便携目录 <LOCALAPPDATA>/Yeow/tools/jdk-<major>* → 常见安装位置。
 * 找不到返回 null：调用方据此**明确标注缺 JDK**，不静默降级。
 */
export function resolveJavaHome(mc, env = process.env) {
  const major = String(javaFor(mc));
  const roots = [
    env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'Yeow', 'tools') : null,
    'C:/Program Files/Eclipse Adoptium',
    'C:/Program Files/Java',
    'C:/Program Files/Microsoft',
  ].filter((d) => d && existsSync(d));
  const binOf = (dir) => join(dir, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
  const majorOf = (dir) => {
    const bin = binOf(dir);
    if (!existsSync(bin)) return null;
    const res = spawnSync(bin, ['-version'], { encoding: 'utf8', windowsHide: true });
    const out = String(res.stdout ?? '') + String(res.stderr ?? '');
    const m = out.match(/version "?(\d+)[._]/);
    return m ? m[1] : null;
  };
  for (const root of roots) {
    for (const d of readdirSync(root)) {
      if (!/^jdk/i.test(d)) continue;
      const full = join(root, d);
      if (majorOf(full) === major) return full;
    }
  }
  // JAVA_HOME 仅作兜底，且排除 JBR（Android Studio 自带 JVM 与本套件不兼容）
  if (env.JAVA_HOME && !/jbr|android/i.test(env.JAVA_HOME) && majorOf(env.JAVA_HOME) === major) return env.JAVA_HOME;
  return null;
}
/**
 * 该版本是否存在某项目的构建（Folia 只覆盖有构建的版本；无构建即 n/a，**不静默跳过**）。
 */
export async function hasBuild(project, mc, attempts = 3) {
  const url = `https://fill.papermc.io/v3/projects/${project}/versions/${mc}/builds`;
  for (let i = 0; i < attempts; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'yeow-tests' }, signal: AbortSignal.timeout(20000) });
      if (r.status === 404) return { known: true, has: false };
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      return { known: true, has: Array.isArray(j) && j.length > 0 };
    } catch { /* 重试 */ }
  }
  // 无法确认（网络/限流）：**不谎报 n/a**——照常运行，让真实错误浮现
  return { known: false, has: true };
}
/** 矩阵自检（供 --matrix 预检与文档生成）：每格的 JDK、客户端数据、平台是否可用。 */
export function describeMatrix() {
  return MATRIX.map((v) => ({
    ...v,
    protocol: protocolOf(v.mc),
    clientData: clientDataAvailable(v.mc),
  }));
}
