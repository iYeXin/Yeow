#!/usr/bin/env node
import { mkdirSync, writeFileSync, readFileSync, existsSync, cpSync, rmSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { createInterface } from 'readline';
import { emitKeypressEvents } from 'readline';

const __dirname = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (f) => argv.includes(f);
const val = (f) => argv.find(a => a.startsWith(f))?.split('=').slice(1).join('=');
// 位置参数（`npm create yeow my-plugin` / `create-yeow my-plugin`）：作为项目名，
// 此前被完全忽略，用户只能靠 `-y --name=` 指定。
const positional = argv.find(a => !a.startsWith('-'));

const yes = flag('-y') || process.env.CI === 'true';
const VERSION = (() => {
    try { return JSON.parse(readFileSync(resolve(__dirname, '..', 'package.json'), 'utf-8')).version || '?'; }
    catch { return '?'; }
})();

const c = { r:'\x1b[0m',b:'\x1b[1m',d:'\x1b[2m',g:'\x1b[32m',y:'\x1b[33m',B:'\x1b[34m',C:'\x1b[36m' };
const _ = (m) => process.stdout.write(m);
const ok = (m) => _(`  ${c.g}✓${c.r} ${m}\n`);

async function prompt(q, def) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const hint = def ? ` ${c.d}[${def}]${c.r}` : '';
    return new Promise(r => rl.question(`  ${c.C}${q}${hint}: `, a => { rl.close(); r(a.trim() || def); }));
}

async function selectLanguage() {
    const modes = ['JavaScript', 'TypeScript'];
    let idx = 0;
    _(`\n  ${c.C}Language${c.r}   ${c.d}press Tab to switch · Enter to confirm${c.r}\n`);
    const render = () => {
        _('\x1b[1A\x1b[2K\r');
        _('  ' + modes.map((m, i) => i === idx
            ? ` ${c.g}${c.b}▸ ${m} ◂${c.r} `
            : ` ${c.d}  ${m}  ${c.r} `
        ).join('') + '\n');
    };
    render();
    return new Promise(resolve => {
        emitKeypressEvents(process.stdin);
        if (process.stdin.isTTY) process.stdin.setRawMode(true);
        process.stdin.resume();
        const onKey = (str, key) => {
            if (key.name === 'tab' || key.name === 'right' || key.name === 'left') {
                if (key.name === 'left') idx = (idx - 1 + modes.length) % modes.length;
                else idx = (idx + 1) % modes.length;
                render();
            } else if (key.name === 'return' || key.name === 'enter') {
                process.stdin.removeListener('keypress', onKey);
                if (process.stdin.isTTY) process.stdin.setRawMode(false);
                process.stdin.pause();
                _('\x1b[1A\x1b[2K\r');
                _(`  ${c.g}→${c.r} ${modes[idx]}\n`);
                resolve(modes[idx] === 'TypeScript');
            } else if (key.name === 'escape' || (key.ctrl && key.name === 'c')) {
                process.exit(0);
            }
        };
        process.stdin.on('keypress', onKey);
    });
}

_(`\n  ${c.b}${c.B}Yeow v${VERSION}${c.r}  ${c.d}— plugin scaffolding${c.r}\n\n`);
if (yes) _(`  ${c.d}non-interactive mode${c.r}\n`);

let name, author, desc, useTs, enableTypeCheck;
if (yes) {
    name = val('--name=') || positional || 'my-yeow-plugin';
    author = val('--author=') || '';
    desc = val('--desc=') || 'A Yeow plugin';
    useTs = flag('--ts');
    enableTypeCheck = useTs && !flag('--no-typecheck');
} else {
    name = await prompt('Project name', positional || 'my-yeow-plugin');
    author = await prompt('Author', '');
    desc = await prompt('Description', 'A Yeow plugin');
    useTs = await selectLanguage();
    if (useTs) enableTypeCheck = true;
}

const tpl = resolve(__dirname, '..', 'templates', 'default');
const dir = resolve(process.cwd(), name);

_('\n');
if (existsSync(dir)) { console.error(`  ${c.y}⚠ ${name} already exists${c.r}\n`); process.exit(1); }

const step = (m) => { _(`  ${c.C}→${c.r} ${m}... `); };
step('Creating project'); mkdirSync(dir, { recursive: true }); ok('done');
step('Copying template'); cpSync(tpl, dir, { recursive: true }); ok('done');

// .gitignore：模板里若有同名文件则以它为基础**补齐**缺失条目，绝不整体覆盖
// （此前无条件 writeFileSync，模板一旦带上 .gitignore，模板内容会被直接丢弃）。
const giPath = resolve(dir, '.gitignore');
const giEntries = ['node_modules/', 'dist/', '.yeow/dev/', '.yeow/test-server/', '*.log'];
const giBase = existsSync(giPath) ? readFileSync(giPath, 'utf-8') : '';
const giLines = new Set(giBase.split(/\r?\n/).map(l => l.trim()));
const giMissing = giEntries.filter(e => !giLines.has(e));
if (giMissing.length) {
    const sep = giBase && !giBase.endsWith('\n') ? '\n' : '';
    const header = giBase ? '# added by create-yeow\n' : '';
    writeFileSync(giPath, giBase + sep + header + giMissing.join('\n') + '\n');
}

const pkg = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf-8'));
pkg.name = name.toLowerCase().replace(/[^a-z0-9-]/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'');
if (author) pkg.author = author;
pkg.description = desc;

writeFileSync(resolve(dir, 'package.json'), JSON.stringify(pkg, null, 2)+'\n');

const cfg = JSON.parse(readFileSync(resolve(dir, 'yeow.config.json'), 'utf-8'));
cfg.name = name; cfg.author = author; cfg.description = desc;
if (useTs) cfg.typecheck = enableTypeCheck;
writeFileSync(resolve(dir, 'yeow.config.json'), JSON.stringify(cfg, null, 4)+'\n');

if (!useTs) {
    rmSync(resolve(dir, 'src', 'index.ts'), { force: true });
    rmSync(resolve(dir, 'tsconfig.json'), { force: true });
    const buildJs = readFileSync(resolve(dir, '.yeow', 'build.js'), 'utf-8').replace("src/index.ts","src/index.js");
    writeFileSync(resolve(dir, '.yeow', 'build.js'), buildJs);
} else {
    rmSync(resolve(dir, 'src', 'index.js'), { force: true });
}

_('\n');
ok(`${c.b}Done!${c.r}\n`);
_(`    cd ${name}\n`);
_(`    npm install\n`);
_(`    npm run dev${c.d}       # start dev server${c.r}\n`);
_(`    npm run build${c.d}     # build plugin JAR${c.r}\n`);
if (useTs && enableTypeCheck) {
    _(`                         ${c.d}(typecheck enabled, set "typecheck" false in yeow.config.json to disable)${c.r}\n`);
}
_('\n');
