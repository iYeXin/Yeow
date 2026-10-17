#!/usr/bin/env node
/**
 * Yeow Runtime → Hangar 发布脚本
 *
 * 一次发布两个版本（都挂在 Paper 平台下）：
 *   paper-<version>  ← yeow-runtime-<version>.jar
 *   folia-<version>  ← yeow-runtime-folia-<version>.jar
 *
 * 用法：
 *   node yeow-runtime/release.mjs --dry-run          # 只校验产物与载荷，不发请求
 *   node yeow-runtime/release.mjs                    # 发布（读取 yeow-runtime/.env）
 *   node yeow-runtime/release.mjs --channel=Beta --description="..." --only=paper
 *
 * 凭证：HANGAR_API_KEY（写在 yeow-runtime/.env，已 ignore）。可用环境变量覆盖。
 */

import { readFileSync, existsSync, statSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const API_BASE = 'https://hangar.papermc.io/api/v1';
const USER_AGENT = 'yeow-release/0.8.0 (+https://github.com/iyexin/yeow)';

// 平台版本兜底（沿用项目既有做法：列出具体小版本；可用 --platform-versions 覆盖）
const FALLBACK_PLATFORM_VERSIONS = [
  '1.18', '1.18.1', '1.18.2',
  '1.19', '1.19.1', '1.19.2', '1.19.3', '1.19.4',
  '1.20', '1.20.1', '1.20.2', '1.20.3', '1.20.4', '1.20.5', '1.20.6',
  '1.21', '1.21.1', '1.21.4', '1.21.8',
  '26.1', '26.1.2',
];

// ── 参数 ────────────────────────────────────────────────────────────

const argv = process.argv.slice(2);
const has = (name) => argv.includes(`--${name}`);
const val = (name) => {
  const hit = argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return undefined;
  if (hit === `--${name}`) return true;
  return hit.slice(name.length + 3);
};

if (has('help')) {
  console.log(`
Yeow Runtime → Hangar 发布

  --dry-run                 只校验：解析版本、读取 jar、打印载荷（不发网络请求）
  --version=<v>             发布版本（默认读 yeow-runtime/jvm/pom.xml）
  --channel=<name>          发布通道（默认 Beta，与项目现有版本一致）
  --description=<text>      版本说明（默认按平台自动生成）
  --project=<slug>          项目 slug（默认 Yeow）
  --platform-versions=a,b   平台版本列表（默认沿用项目最新版本）
  --paper-jar=<path>        Paper 运行时 jar
  --folia-jar=<path>        Folia 运行时 jar
  --only=paper|folia        只发布其中一个
  --require-new             版本已存在时报错退出（默认跳过）
  --check                   鉴权并打印项目状态与发布计划（不上传）
  --help
`);
  process.exit(0);
}

const dryRun = has('dry-run');
const requireNew = has('require-new');
const only = val('only');

// ── 环境变量 ────────────────────────────────────────────────────────

function parseEnvFile(path) {
  if (!existsSync(path)) return {};
  const out = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

const env = {
  ...parseEnvFile(join(ROOT, '.env')),
  ...parseEnvFile(join(ROOT, 'yeow-runtime', '.env')),
  ...process.env, // 显式环境变量优先
};

const apiKey = env.HANGAR_API_KEY || '';
const project = val('project') || env.HANGAR_PROJECT || 'Yeow';
const channel = val('channel') || env.HANGAR_CHANNEL || 'Beta';

/** 任何输出都不得出现 API key。 */
const redact = (text) => (apiKey ? String(text).split(apiKey).join('***') : String(text));

function fail(message, code = 1) {
  console.error(`\n✗ ${redact(message)}\n`);
  process.exit(code);
}

// ── 版本与产物 ──────────────────────────────────────────────────────

function readPomVersion() {
  const pom = readFileSync(join(ROOT, 'yeow-runtime', 'jvm', 'pom.xml'), 'utf8');
  const m = /<artifactId>yeow-runtime-parent<\/artifactId>\s*<version>([^<]+)<\/version>/.exec(pom);
  if (!m) throw new Error('无法从 yeow-runtime/jvm/pom.xml 读取版本');
  return m[1].trim();
}

/** 从 jar 读取单个文本条目（最小 ZIP 解析，避免引入依赖）。 */
function readZipEntry(file, wanted) {
  const buf = readFileSync(file);
  let eocd = -1;
  const min = Math.max(0, buf.length - 22 - 65536);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error(`${basename(file)} 不是有效的 jar/zip`);
  const entries = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < entries; i++) {
    if (buf.readUInt32LE(offset) !== 0x02014b50) break;
    const method = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const nameLength = buf.readUInt16LE(offset + 28);
    const extraLength = buf.readUInt16LE(offset + 30);
    const commentLength = buf.readUInt16LE(offset + 32);
    const localOffset = buf.readUInt32LE(offset + 42);
    const name = buf.toString('utf8', offset + 46, offset + 46 + nameLength);
    if (name === wanted) {
      const localNameLength = buf.readUInt16LE(localOffset + 26);
      const localExtraLength = buf.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localNameLength + localExtraLength;
      const data = buf.subarray(start, start + compressedSize);
      return (method === 0 ? data : inflateRawSync(data)).toString('utf8');
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return null;
}

function resolveJar(explicit, candidates, label) {
  if (explicit) {
    if (!existsSync(explicit)) fail(`${label} jar 不存在：${explicit}`);
    return resolve(explicit);
  }
  for (const p of candidates) {
    if (existsSync(p)) return resolve(p);
  }
  fail(`${label} jar 未找到，已尝试：\n  ${candidates.join('\n  ')}\n先执行 mvn -f yeow-runtime/jvm/pom.xml package`);
}

function validateJar(file, version, expectedMain) {
  const yml = readZipEntry(file, 'plugin.yml');
  if (!yml) fail(`${basename(file)} 缺少 plugin.yml`);
  const versionMatch = /^version:\s*(.+)$/m.exec(yml);
  const mainMatch = /^main:\s*(.+)$/m.exec(yml);
  if (!versionMatch) fail(`${basename(file)} 的 plugin.yml 缺少 version`);
  const jarVersion = versionMatch[1].trim().replace(/^['"]|['"]$/g, '');
  if (jarVersion !== version) {
    fail(`${basename(file)} 的 plugin.yml 版本是 ${jarVersion}，与发布版本 ${version} 不一致`);
  }
  if (mainMatch && expectedMain && mainMatch[1].trim() !== expectedMain) {
    fail(`${basename(file)} 的 main 是 ${mainMatch[1].trim()}，期望 ${expectedMain}`);
  }
  return yml;
}

const version = String(val('version') || env.HANGAR_VERSION || readPomVersion());
const assetsDir = join(ROOT, 'create-yeow', 'templates', 'default', '.yeow', 'assets');
const targetDir = join(ROOT, 'yeow-runtime', 'jvm');

const paperJar = resolveJar(
  val('paper-jar'),
  [
    join(targetDir, 'paper', 'target', `yeow-runtime-${version}.jar`),
    join(assetsDir, `yeow-runtime-${version}.jar`),
  ],
  'Paper',
);
const foliaJar = resolveJar(
  val('folia-jar'),
  [
    join(targetDir, 'folia', 'target', `yeow-runtime-folia-${version}.jar`),
    join(assetsDir, `yeow-runtime-folia-${version}.jar`),
  ],
  'Folia',
);

validateJar(paperJar, version, 'yeow.paper.YeowRuntime');
validateJar(foliaJar, version, 'yeow.folia.FoliaRuntime');

// ── HTTP ────────────────────────────────────────────────────────────

async function request(path, { method = 'GET', token, body } = {}) {
  const headers = { 'User-Agent': USER_AGENT, Accept: 'application/json' };
  if (token) headers.Authorization = `HangarAuth ${token}`;
  const res = await fetch(`${API_BASE}${path}`, { method, headers, body });
  const text = await res.text();
  let json;
  try { json = text ? JSON.parse(text) : undefined; } catch { /* 非 JSON 响应 */ }
  return { res, text, json };
}

async function authenticate() {
  if (!apiKey) {
    fail('未配置 HANGAR_API_KEY：写入 yeow-runtime/.env，或设置同名环境变量（模板见 .env.example）');
  }
  const { res, json, text } = await request(`/authenticate?apiKey=${encodeURIComponent(apiKey)}`, { method: 'POST' });
  if (res.status !== 200 || !json?.token) {
    fail(`Hangar 鉴权失败（HTTP ${res.status}）：${redact(text).slice(0, 300)}`);
  }
  return json.token;
}

async function existingVersionNames(token) {
  const names = new Set();
  let offset = 0;
  const limit = 25;
  for (let guard = 0; guard < 20; guard++) {
    const { res, json } = await request(`/projects/${project}/versions?limit=${limit}&offset=${offset}`, { token });
    if (res.status !== 200 || !json?.result) break;
    for (const v of json.result) names.add(v.name);
    const count = json.pagination?.count ?? json.result.length;
    offset += limit;
    if (offset >= count) break;
  }
  return names;
}

function platformVersionsFrom(versions, latest) {
  const explicit = val('platform-versions') || env.HANGAR_PLATFORM_VERSIONS;
  if (typeof explicit === 'string' && explicit.trim()) {
    return explicit.split(',').map((s) => s.trim()).filter(Boolean);
  }
  const inherited = latest?.platformDependencies?.PAPER;
  if (Array.isArray(inherited) && inherited.length) return inherited;
  return FALLBACK_PLATFORM_VERSIONS;
}

function buildPayload({ name, description, platformVersions }) {
  return {
    version: name,
    channel,
    description,
    platformDependencies: { PAPER: platformVersions },
    pluginDependencies: {},
    files: [{ platforms: ['PAPER'], externalUrl: null }],
  };
}

async function upload({ token, name, description, platformVersions, jar }) {
  const payload = buildPayload({ name, description, platformVersions });
  const form = new FormData();
  form.append('versionUpload', new Blob([JSON.stringify(payload)], { type: 'application/json' }));
  form.append('files', new Blob([readFileSync(jar)], { type: 'application/java-archive' }), basename(jar));

  const res = await fetch(`${API_BASE}/projects/${project}/upload`, {
    method: 'POST',
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
      Authorization: `HangarAuth ${token}`,
    },
    body: form,
  });
  const text = await res.text();
  if (res.status !== 200) {
    fail(`上传 ${name} 失败（HTTP ${res.status}）：${redact(text).slice(0, 600)}`);
  }
  let url = null;
  try { url = JSON.parse(text)?.url ?? null; } catch { /* 忽略 */ }
  return { url, payload };
}

// ── 主流程 ──────────────────────────────────────────────────────────

const targets = [
  {
    platform: 'paper',
    name: `paper-${version}`,
    jar: paperJar,
    description: val('description') || `Paper 版 Yeow 运行时 ${version}`,
  },
  {
    platform: 'folia',
    name: `folia-${version}`,
    jar: foliaJar,
    description: val('description') || `Folia 版 Yeow 运行时 ${version}`,
  },
].filter((t) => !only || t.platform === only);

if (!targets.length) fail(`--only=${only} 无效（可选 paper / folia）`);

const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

console.log(`\nYeow 运行时 ${version} → Hangar 项目 ${project} / 通道 ${channel}`);
for (const t of targets) {
  const size = statSync(t.jar).size;
  console.log(`  ${t.name.padEnd(16)} ${basename(t.jar).padEnd(34)} ${(size / 1024 / 1024).toFixed(2)} MiB  sha256 ${sha256(t.jar).slice(0, 12)}…`);
}

if (dryRun) {
  const platformVersions = platformVersionsFrom(null, null);
  for (const t of targets) {
    console.log(`\n[dry-run] ${t.name} 载荷：`);
    console.log(JSON.stringify(buildPayload({ name: t.name, description: t.description, platformVersions }), null, 2));
  }
  console.log('\n✓ dry-run 通过（未发送网络请求）\n');
  process.exit(0);
}

const token = await authenticate();

const latest = (await request(`/projects/${project}/versions?limit=1`, { token })).json?.result?.[0];
const platformVersions = platformVersionsFrom(null, latest);
console.log(`  平台版本 ${platformVersions.length} 项：${platformVersions.join(', ')}`);

const existing = await existingVersionNames(token);

if (has('check')) {
  console.log('\n[check] 鉴权成功；项目现有版本：');
  const known = [...existing];
  console.log(`  ${known.length} 个：${known.slice(0, 8).join(', ')}${known.length > 8 ? ' …' : ''}`);
  for (const t of targets) {
    console.log(`  ${existing.has(t.name) ? '已存在（将跳过）' : '待发布'}：${t.name}`);
  }
  console.log('\n✓ check 通过（未上传）\n');
  process.exit(0);
}

let uploaded = 0;
let skipped = 0;

for (const t of targets) {
  if (existing.has(t.name)) {
    if (requireNew) fail(`版本 ${t.name} 已存在（--require-new）；请提升版本号后重试`);
    console.log(`  - ${t.name} 已存在，跳过`);
    skipped++;
    continue;
  }
  const { url } = await upload({ token, name: t.name, description: t.description, platformVersions, jar: t.jar });
  uploaded++;
  console.log(`  ✓ ${t.name} 已发布${url ? `：${url}` : ''}`);
}

console.log(`\n完成：发布 ${uploaded} 个版本，跳过 ${skipped} 个。`);
if (uploaded && project === 'Yeow') {
  console.log('项目页：https://hangar.papermc.io/iYeXin/Yeow/versions\n');
}
