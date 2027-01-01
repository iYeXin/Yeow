#!/usr/bin/env node
/**
 * Yeow Runtime 发布脚本（Hangar + Modrinth）
 *
 * 一次发布两个版本：
 *   paper-<version>  ← yeow-runtime-<version>.jar        （Hangar: paper-<version>；Modrinth: <version>-paper）
 *   folia-<version>  ← yeow-runtime-folia-<version>.jar  （Hangar: folia-<version>；Modrinth: <version>-folia）
 *
 * 用法：
 *   node yeow-runtime/release.mjs --check            # 鉴权 + 打印发布计划（不上传）
 *   node yeow-runtime/release.mjs --dry-run          # 只校验产物与载荷，不发请求
 *   node yeow-runtime/release.mjs                    # 发布到 Hangar 与 Modrinth（读取 yeow-runtime/.env / 环境变量）
 *   node yeow-runtime/release.mjs --description-file=release-notes.md
 *   node yeow-runtime/release.mjs --sync-page-only --main-page-file=yeow-runtime/hangar/main-page.md
 *   node yeow-runtime/release.mjs --sync-page-only --modrinth-page-file=yeow-runtime/modrinth/main-page.md
 *
 * 发布后默认把新版本设为 Pin、取消旧版本的 Pin（--no-pin / --no-unpin 可关闭）。
 * Pin 通过 Hangar 的版本 pin 端点实现（Hangar 未提供公开替代；失败只告警，不影响发布结果）。
 * Modrinth 方面：上传 version 并可选同步项目主页（PATCH /project）；不修改 Modrinth 的项目/版本状态。
 *
 * 凭证：HANGAR_API_KEY、MODRINTH_API_KEY（写在 yeow-runtime/.env，或同名环境变量）。缺失/无效时按选项跳过或失败。
 */

import { readFileSync, existsSync, statSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const API_BASE = 'https://hangar.papermc.io/api/v1';
const MODRINTH_API_BASE = 'https://api.modrinth.com/v2';
// 版本 Pin 只有内部端点（Hangar 前端同款）；公开 API 未提供替代。
const API_INTERNAL = 'https://hangar.papermc.io/api/internal';
const USER_AGENT = 'yeow-release/0.9.1 (+https://github.com/iyexin/yeow)';

// 平台版本兜底（沿用项目既有做法：列出具体小版本；可用 --platform-versions 覆盖）
const FALLBACK_PLATFORM_VERSIONS = [
  '1.18', '1.18.1', '1.18.2',
  '1.19', '1.19.1', '1.19.2', '1.19.3', '1.19.4',
  '1.20', '1.20.1', '1.20.2', '1.20.3', '1.20.4', '1.20.5', '1.20.6',
  '1.21', '1.21.1', '1.21.4', '1.21.8',
  '26.1', '26.1.2', '26.2', '26.3',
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
  --description=<text>      版本说明（两个平台共用；默认按平台自动生成）
  --description-paper=<t>   仅 Paper 版说明（优先于 --description）
  --description-folia=<t>   仅 Folia 版说明
  --description-file=<path> 从文件读取说明：纯文本用于两个平台；JSON 支持 {"paper": "...", "folia": "..."}
  --no-pin                  发布后不修改 Pin
  --no-unpin                只 Pin 新版本，不取消旧版本的 Pin
  --main-page-file=<path>   发布后同步 Hangar 项目主页（markdown 源可放 yeow-runtime/hangar/main-page.md）
  --modrinth-page-file=<path> 同步 Modrinth 项目主页（PATCH /project body；markdown 源可放 yeow-runtime/modrinth/main-page.md）
  --sync-page-only          只同步主页，不发布版本（需 --main-page-file 和/或 --modrinth-page-file）
  --no-modrinth             跳过 Modrinth（未配置 MODRINTH_API_KEY 时默认也会跳过）
  --modrinth-project=<slug> Modrinth 项目 id/slug（默认 yeow）
  --modrinth-version-type=release|beta|alpha   Modrinth 版本类型（默认取 Hangar 通道小写，Beta→beta）
  --project=<slug>          Hangar 项目 slug（默认 Yeow）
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
const modrinthKey = env.MODRINTH_API_KEY || '';
const modrinthProject = val('modrinth-project') || env.MODRINTH_PROJECT || 'yeow';
const useModrinth = Boolean(modrinthKey) && !has('no-modrinth');

/** 任何输出都不得出现 API key。 */
const redact = (text) => {
  let out = String(text);
  for (const key of [apiKey, modrinthKey]) {
    if (key) out = out.split(key).join('***');
  }
  return out;
};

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

async function request(path, { method = 'GET', token, body, base = API_BASE } = {}) {
  const headers = { 'User-Agent': USER_AGENT, Accept: 'application/json' };
  if (token) headers.Authorization = `HangarAuth ${token}`;
  const res = await fetch(`${base}${path}`, { method, headers, body });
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
  if (Array.isArray(inherited) && inherited.length) {
    // 新版本可能只声明在兜底列表里（例如最新线上版本尚未包含 26.3）；合并而不是丢弃。
    const merged = [...inherited];
    for (const v of FALLBACK_PLATFORM_VERSIONS) if (!merged.includes(v)) merged.push(v);
    return merged;
  }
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

// ── 版本说明 ────────────────────────────────────────────────────────

function resolveDescription(platform, name) {
  const perPlatform = val(`description-${platform}`);
  if (typeof perPlatform === 'string' && perPlatform.trim()) return perPlatform;

  const file = val('description-file');
  if (typeof file === 'string' && file) {
    const path = resolve(process.cwd(), file);
    if (!existsSync(path)) fail(`--description-file 不存在：${path}`);
    const text = readFileSync(path, 'utf8');
    try {
      const json = JSON.parse(text);
      if (json && typeof json === 'object' && typeof json[platform] === 'string') return json[platform];
    } catch { /* 纯文本 */ }
    return text.trim();
  }

  const shared = val('description');
  if (typeof shared === 'string' && shared.trim()) return shared;

  const label = platform === 'paper' ? 'Paper' : 'Folia';
  return [
    `Yeow 运行时 ${version}（${label} 平台）。`,
    '',
    '放置到服务器的 plugins/ 目录即可；插件包（.yeow.zip）在 Paper 与 Folia 之间通用。',
    '',
    '变更：https://cn.yexin.wiki/yeow/v1/changelog',
  ].join('\n');
}

// ── Pin（发布后把新版本置顶、旧版本取消置顶） ──────────────────────

async function projectInfo(token) {
  const { res, json } = await request(`/projects/${project}`, { token });
  if (res.status !== 200 || !json?.id) fail(`读取项目信息失败（HTTP ${res.status}）`);
  return { id: json.id, owner: json.namespace?.owner ?? null };
}

async function listVersions(token) {
  const all = [];
  let offset = 0;
  const limit = 25;
  for (let guard = 0; guard < 20; guard++) {
    const { res, json } = await request(`/projects/${project}/versions?limit=${limit}&offset=${offset}`, { token });
    if (res.status !== 200 || !json?.result) break;
    all.push(...json.result);
    const count = json.pagination?.count ?? all.length;
    offset += limit;
    if (offset >= count) break;
  }
  return all;
}

async function setPinned(token, projectId, versionId, value) {
  const { res, text } = await request(
    `/versions/version/${projectId}/${versionId}/pinned?value=${value}`,
    { method: 'POST', token, base: API_INTERNAL },
  );
  if (res.status !== 200 && res.status !== 204) {
    throw new Error(`HTTP ${res.status} ${redact(text).slice(0, 200)}`);
  }
}

async function applyPins(token, { projectId, keepIds }) {
  const versions = await listVersions(token);
  const pinnedOld = versions.filter((v) => v.pinnedStatus === 'VERSION' && !keepIds.has(String(v.id)));
  const newOnes = versions.filter((v) => keepIds.has(String(v.id)));

  if (!has('no-unpin')) {
    for (const v of pinnedOld) {
      try {
        await setPinned(token, projectId, v.id, false);
        console.log(`  - 取消 Pin：${v.name}`);
      } catch (e) {
        console.warn(`  ! 取消 Pin 失败（${v.name}）：${redact(e.message)}（不影响发布）`);
      }
    }
  }
  for (const v of newOnes) {
    if (v.pinnedStatus === 'VERSION') continue;
    try {
      await setPinned(token, projectId, v.id, true);
      console.log(`  ✓ Pin：${v.name}`);
    } catch (e) {
      console.warn(`  ! Pin 失败（${v.name}）：${redact(e.message)}（不影响发布）`);
    }
  }
}

async function updateMainPage(token, file) {
  const path = resolve(process.cwd(), file);
  if (!existsSync(path)) fail(`--main-page-file 不存在：${path}`);
  const content = readFileSync(path, 'utf8');
  const res = await fetch(`${API_BASE}/pages/editmain/${project}`, {
    method: 'PATCH',
    headers: {
      'User-Agent': USER_AGENT,
      'Content-Type': 'application/json',
      Authorization: `HangarAuth ${token}`,
    },
    body: JSON.stringify({ content }),
  });
  if (res.status !== 200) {
    const text = await res.text();
    fail(`更新主页失败（HTTP ${res.status}）：${redact(text).slice(0, 300)}`);
  }
}

// ── Modrinth（https://docs.modrinth.com/api/） ─────────────────────

const MODRINTH_LOADERS = {
  paper: ['paper', 'purpur', 'bukkit'],
  folia: ['folia'],
};

function modrinthVersionType() {
  const explicit = val('modrinth-version-type');
  if (typeof explicit === 'string' && explicit) {
    if (!['release', 'beta', 'alpha'].includes(explicit)) fail('--modrinth-version-type 只能是 release/beta/alpha');
    return explicit;
  }
  const c = channel.toLowerCase();
  return ['release', 'beta', 'alpha'].includes(c) ? c : 'beta';
}

/** 与 Hangar 的 paper-<v>/folia-<v> 一一对应；Modrinth 的 version_number 用 <v>-paper / <v>-folia。 */
function modrinthVersionMeta(t, gameVersions, projectId = modrinthProject) {
  const label = t.platform === 'paper' ? 'Paper' : 'Folia';
  return {
    project_id: projectId,
    name: `Yeow ${version} (${label})`,
    version_number: `${version}-${t.platform}`,
    changelog: t.description,
    dependencies: [],
    game_versions: gameVersions,
    version_type: modrinthVersionType(),
    loaders: MODRINTH_LOADERS[t.platform] ?? [t.platform],
    featured: false,
    file_parts: ['file'],
    primary_file: 'file',
  };
}

async function modrinthRequest(path, { method = 'GET', token = modrinthKey, body, jsonBody } = {}) {
  const headers = { 'User-Agent': USER_AGENT, Accept: 'application/json' };
  if (token) headers.Authorization = token;
  let payload = body;
  if (jsonBody !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(jsonBody);
  }
  const res = await fetch(`${MODRINTH_API_BASE}${path}`, { method, headers, body: payload });
  const text = await res.text();
  let json;
  try { json = text ? JSON.parse(text) : undefined; } catch { /* 非 JSON 响应 */ }
  return { res, text, json };
}

async function modrinthProjectInfo() {
  const { res, json, text } = await modrinthRequest(`/project/${encodeURIComponent(modrinthProject)}`);
  if (res.status !== 200 || !json?.id) {
    fail(`读取 Modrinth 项目失败（HTTP ${res.status}）：${redact(text).slice(0, 300)}`);
  }
  return json;
}

async function modrinthVersions() {
  const { res, json, text } = await modrinthRequest(`/project/${encodeURIComponent(modrinthProject)}/version`);
  if (res.status !== 200 || !Array.isArray(json)) {
    fail(`读取 Modrinth 版本列表失败（HTTP ${res.status}）：${redact(text).slice(0, 300)}`);
  }
  return json;
}

/** 用 Modrinth 的 game_version 标签过滤，避免上传未发布的版本号。 */
async function filterModrinthGameVersions(platformVersions) {
  const { res, json } = await modrinthRequest('/tag/game_version');
  if (res.status !== 200 || !Array.isArray(json)) return platformVersions;
  const valid = new Set(json.map((v) => v.version));
  return platformVersions.filter((v) => valid.has(v));
}

async function modrinthUpload({ meta, jar }) {
  const form = new FormData();
  form.append('data', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
  form.append('file', new Blob([readFileSync(jar)], { type: 'application/java-archive' }), basename(jar));
  const res = await fetch(`${MODRINTH_API_BASE}/version`, {
    method: 'POST',
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
      Authorization: modrinthKey,
    },
    body: form,
  });
  const text = await res.text();
  if (res.status !== 200) {
    fail(`Modrinth 上传 ${meta.version_number} 失败（HTTP ${res.status}）：${redact(text).slice(0, 600)}`);
  }
  let url = null;
  try {
    const j = JSON.parse(text);
    if (j?.id) url = `https://modrinth.com/mod/${modrinthProject}/version/${j.id}`;
  } catch { /* 忽略 */ }
  return { url, meta };
}

async function updateModrinthPage(file) {
  const path = resolve(process.cwd(), file);
  if (!existsSync(path)) fail(`--modrinth-page-file 不存在：${path}`);
  const content = readFileSync(path, 'utf8');
  const { res, text } = await modrinthRequest(`/project/${encodeURIComponent(modrinthProject)}`, {
    method: 'PATCH',
    jsonBody: {
      body: content,
      wiki_url: 'https://cn.yexin.wiki/yeow/v1/',
    },
  });
  if (res.status !== 204 && res.status !== 200) {
    fail(`更新 Modrinth 项目主页失败（HTTP ${res.status}）：${redact(text).slice(0, 300)}`);
  }
}

// ── 主流程 ──────────────────────────────────────────────────────────

async function run() {
const targets = [
  { platform: 'paper', name: `paper-${version}`, jar: paperJar },
  { platform: 'folia', name: `folia-${version}`, jar: foliaJar },
]
  .filter((t) => !only || t.platform === only)
  .map((t) => ({ ...t, description: resolveDescription(t.platform, t.name) }));

if (!targets.length) fail(`--only=${only} 无效（可选 paper / folia）`);

const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

console.log(`\nYeow 运行时 ${version} → Hangar 项目 ${project} / 通道 ${channel}${useModrinth ? ` · Modrinth 项目 ${modrinthProject}` : ''}`);
for (const t of targets) {
  const size = statSync(t.jar).size;
  console.log(`  ${t.name.padEnd(16)} ${basename(t.jar).padEnd(34)} ${(size / 1024 / 1024).toFixed(2)} MiB  sha256 ${sha256(t.jar).slice(0, 12)}…`);
}

if (dryRun) {
  const platformVersions = platformVersionsFrom(null, null);
  for (const t of targets) {
    console.log(`\n[dry-run] ${t.name} Hangar 载荷：`);
    console.log(JSON.stringify(buildPayload({ name: t.name, description: t.description, platformVersions }), null, 2));
    if (useModrinth) {
      console.log(`\n[dry-run] ${version}-${t.platform} Modrinth 载荷（project_id 使用 slug；实际上传用项目 id；game_versions 会按 /tag/game_version 过滤）：`);
      console.log(JSON.stringify(modrinthVersionMeta(t, platformVersions), null, 2));
    }
  }
  if (!useModrinth) console.log('\n[dry-run] Modrinth 跳过（未配置 MODRINTH_API_KEY 或 --no-modrinth）');
  const mainPageFile = val('main-page-file');
  const modrinthPageFile = val('modrinth-page-file');
  if (typeof mainPageFile === 'string' && mainPageFile) console.log(`\n[dry-run] 将同步 Hangar 项目主页：${mainPageFile}`);
  if (typeof modrinthPageFile === 'string' && modrinthPageFile) {
    if (!useModrinth) console.log(`\n[dry-run] Modrinth 主页同步已跳过（未配置 MODRINTH_API_KEY 或 --no-modrinth）：${modrinthPageFile}`);
    else console.log(`\n[dry-run] 将同步 Modrinth 项目主页：${modrinthPageFile}`);
  }
  console.log('\n✓ dry-run 通过（未发送网络请求）\n');
  return;
}

const mainPageFile = val('main-page-file');
const modrinthPageFile = val('modrinth-page-file');

if (has('sync-page-only')) {
  if (!mainPageFile && !modrinthPageFile) fail('--sync-page-only 需要 --main-page-file=<path> 和/或 --modrinth-page-file=<path>');
  let updated = false;
  if (typeof mainPageFile === 'string' && mainPageFile) {
    const hangarToken = await authenticate();
    await updateMainPage(hangarToken, mainPageFile);
    updated = true;
  }
  if (typeof modrinthPageFile === 'string' && modrinthPageFile) {
    if (!useModrinth) fail('同步 Modrinth 主页需要配置 MODRINTH_API_KEY（且不能使用 --no-modrinth）');
    await updateModrinthPage(modrinthPageFile);
    updated = true;
  }
  if (updated) console.log('✓ 项目主页已更新\n');
  return;
}

const token = await authenticate();

let modrinth = null;
if (useModrinth) {
  // 不调用 /user：项目级 PAT 可能没有 USER_READ scope，但仍可写项目/上传版本。
  const info = await modrinthProjectInfo();
  const versions = await modrinthVersions();
  modrinth = {
    projectId: info.id,
    versionNumbers: new Set(versions.map((v) => v.version_number)),
  };
  console.log(`  Modrinth 项目 ${modrinthProject}（${info.id}）现有 ${versions.length} 个版本`);
}

const latest = (await request(`/projects/${project}/versions?limit=1`, { token })).json?.result?.[0];
const platformVersions = platformVersionsFrom(null, latest);
console.log(`  平台版本 ${platformVersions.length} 项：${platformVersions.join(', ')}`);

let modrinthGameVersions = null;
if (modrinth) {
  modrinthGameVersions = await filterModrinthGameVersions(platformVersions);
  if (!modrinthGameVersions.length) fail('Modrinth 没有匹配到可用的 game_versions');
  console.log(`  Modrinth game_versions ${modrinthGameVersions.length} 项：${modrinthGameVersions.join(', ')}`);
  console.log(`  Modrinth 版本类型：${modrinthVersionType()}；loaders：paper→${MODRINTH_LOADERS.paper.join('/')}，folia→${MODRINTH_LOADERS.folia.join('/')}`);
} else if (!modrinthKey) {
  console.log('  （未配置 MODRINTH_API_KEY：跳过 Modrinth）');
} else {
  console.log('  （--no-modrinth：跳过 Modrinth）');
}

const existing = await existingVersionNames(token);

if (has('check')) {
  console.log('\n[check] Hangar 鉴权成功；项目现有版本：');
  const known = [...existing];
  console.log(`  ${known.length} 个：${known.slice(0, 8).join(', ')}${known.length > 8 ? ' …' : ''}`);
  for (const t of targets) {
    console.log(`  ${existing.has(t.name) ? '已存在（将跳过）' : '待发布'}：${t.name}`);
  }
  const versions = await listVersions(token);
  const pinned = versions.filter((v) => v.pinnedStatus === 'VERSION').map((v) => v.name);
  console.log(`  当前 Pin：${pinned.length ? pinned.join(', ') : '（无）'}`);
  if (!has('no-pin')) console.log('  发布后：Pin 新版本，并取消其它版本的 Pin');
  if (modrinth) {
    console.log('\n[check] Modrinth 项目可读（写权限由上传/PATCH 时验证）；待发布版本：');
    for (const t of targets) {
      const meta = modrinthVersionMeta(t, modrinthGameVersions, modrinth.projectId);
      console.log(`  ${modrinth.versionNumbers.has(meta.version_number) ? '已存在（将跳过）' : '待发布'}：${meta.version_number}`);
    }
  }
  console.log('\n✓ check 通过（未上传）\n');
  return;
}

let uploaded = 0;
let skipped = 0;
let modrinthUploaded = 0;
let modrinthSkipped = 0;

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

if (modrinth) {
  for (const t of targets) {
    const meta = modrinthVersionMeta(t, modrinthGameVersions, modrinth.projectId);
    if (modrinth.versionNumbers.has(meta.version_number)) {
      console.log(`  - Modrinth ${meta.version_number} 已存在，跳过`);
      modrinthSkipped++;
      continue;
    }
    const { url } = await modrinthUpload({ meta, jar: t.jar });
    modrinthUploaded++;
    console.log(`  ✓ Modrinth ${meta.version_number} 已发布${url ? `：${url}` : ''}`);
  }
}

if (!has('no-pin') && uploaded > 0) {
  console.log('  更新 Pin…');
  const info = await projectInfo(token);
  const names = new Set(targets.map((t) => t.name));
  const keepIds = new Set(
    (await listVersions(token)).filter((v) => names.has(v.name)).map((v) => String(v.id)),
  );
  if (keepIds.size) await applyPins(token, { projectId: info.id, keepIds });
}

if (typeof mainPageFile === 'string' && mainPageFile) {
  await updateMainPage(token, mainPageFile);
  console.log('  ✓ Hangar 项目主页已更新');
}

if (typeof modrinthPageFile === 'string' && modrinthPageFile) {
  if (!useModrinth) fail('同步 Modrinth 主页需要配置 MODRINTH_API_KEY（且不能使用 --no-modrinth）');
  await updateModrinthPage(modrinthPageFile);
  console.log('  ✓ Modrinth 项目主页已更新');
}

console.log(`\n完成：Hangar 发布 ${uploaded} / 跳过 ${skipped}${modrinth ? `；Modrinth 发布 ${modrinthUploaded} / 跳过 ${modrinthSkipped}` : ''}。`);
if ((uploaded || modrinthUploaded) && project === 'Yeow') {
  console.log('Hangar 项目页：https://hangar.papermc.io/iYeXin/Yeow/versions');
  if (modrinth) console.log(`Modrinth 项目页：https://modrinth.com/mod/${modrinthProject}`);
  console.log('');
}
}

await run();
