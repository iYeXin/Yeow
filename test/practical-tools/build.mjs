/**
 * 构建 practical-tools → `dist/practical-tools-<version>.yeow.zip`
 *
 * 与模板的 `.yeow/build.js` 产出一致：
 *   `.yeow/main.js` + `yeow.json`（扁平 zip，根目录下两项）
 *
 * `yeow-api` **直接指向仓库源码**（`../../yeow-api/src/index.ts`，见 `alias`），
 * 因此不依赖 `node_modules` 里安装的 yeow-api 副本；`npm install` 只用于装 esbuild / adm-zip。
 * 仓库里若没有本地 node_modules，会回退到 `tests/node_modules`（CI/本仓库自带的依赖）。
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(readFileSync(resolve(root, 'yeow.config.json'), 'utf8'));
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));

/** 先按正常模块解析，失败则回退到 `tests/node_modules`（本仓库自带依赖）。 */
async function loadDep(name) {
  try {
    return await import(name);
  } catch {
    const anchor = resolve(root, '../../tests/package.json');
    if (!existsSync(anchor)) {
      throw new Error(`缺少依赖 ${name}：请运行 npm install，或先安装 tests/ 的依赖`);
    }
    const requireFromTests = createRequire(anchor);
    return import(pathToFileURL(requireFromTests.resolve(name)).href);
  }
}

const esbuild = await loadDep('esbuild');
const admZipMod = await loadDep('adm-zip');
const AdmZip = admZipMod.default ?? admZipMod;

const outDir = resolve(root, 'dist');
const entry = resolve(root, 'src/index.ts');
const apiSource = resolve(root, '../../yeow-api/src/index.ts');
const name = cfg.name ?? pkg.name;
const version = cfg.version ?? pkg.version;
const zipPath = resolve(outDir, `${name}-${version}.yeow.zip`);

if (!existsSync(apiSource)) {
  throw new Error(`找不到 yeow-api 源码：${apiSource}（期望在仓库根的 yeow-api/src/index.ts）`);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(resolve(outDir, '.yeow'), { recursive: true });

await esbuild.build({
  absWorkingDir: root,
  entryPoints: [entry],
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: ['es2022'],
  outfile: resolve(outDir, '.yeow/main.js'),
  legalComments: 'none',
  logLevel: 'info',
  // yeow-api 直接吃源码（与 package.json 的 `file:../../yeow-api` 对应）
  alias: { 'yeow-api': apiSource },
});

// 插件元数据：与 `create-yeow` 产出的 yeow.json 同形
const meta = {
  name,
  version,
  description: cfg.description ?? '',
  api: cfg.api ?? '1.18',
  permissions: cfg.permissions ?? [],
  computedPermissions: cfg.computedPermissions ?? cfg.permissions ?? [],
  native: [],
};
writeFileSync(resolve(outDir, 'yeow.json'), JSON.stringify(meta), 'utf8');

const zip = new AdmZip();
zip.addLocalFile(resolve(outDir, 'yeow.json'));
zip.addLocalFolder(resolve(outDir, '.yeow'), '.yeow');
zip.writeZip(zipPath);

const sizeKb = (readFileSync(zipPath).length / 1024).toFixed(1);
console.log(`\n✓ 构建完成：${zipPath}（${sizeKb} KB）`);
console.log('  安装：把该 .yeow.zip 放进 <gameDir>/yeow/ 后重启服务器');
