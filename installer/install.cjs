'use strict';

// One-time Tavern owner setup. Subsequent releases arrive through the normal Git update.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createRequire } = require('node:module');
const { randomUUID } = require('node:crypto');
const { createInterface } = require('node:readline/promises');

const exists = fs.existsSync;
const join = path.join;
const { execFileSync } = require('node:child_process');
const { verify, createHash } = require('node:crypto');
const repository = 'https://github.com/vpocket-99/st-pocket-phone';
const bundled = path.resolve(__dirname, '..');

const plugin = 'pocket-phone-speech';
const ext = 'st-pocket-phone';

function findTavern() {
    const arg = process.argv[2];
    const candidates = arg ? [arg] : [process.cwd(), join(os.homedir(), 'SillyTavern')];
    if (!arg) for (let d = bundled; d !== path.dirname(d); d = path.dirname(d)) candidates.push(d);
    for (const dir of candidates) {
        if (exists(join(dir, 'server.js')) && exists(join(dir, 'src', 'plugin-loader.js'))) return fs.realpathSync(dir);
    }
    throw Error('找不到酒馆。请在 SillyTavern 目录运行安装器，或用 node install.cjs "酒馆目录" 指定位置。');
}

function git(dir, ...args) {
    return execFileSync('git', ['-C', dir, ...args], { encoding:'utf8', stdio:['ignore','pipe','pipe'] }).trim();
}

function collect(source, target, plan) {
    for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
        if (entry.name === '.git') continue;
        const from = join(source, entry.name);
        const to = join(target, entry.name);
        if (entry.isDirectory()) collect(from, to, plan);
        else if (entry.isFile()) plan.push({ from, to });
        else throw Error('安装包内含异常文件：' + entry.name);
    }
}

function extensionDirs(root, config) {
    const global = join(root, 'public', 'scripts', 'extensions', 'third-party', ext);
    const data = path.resolve(root, config.dataRoot || 'data');
    const dirs = exists(global) ? [global] : [];
    if (exists(data)) {
        for (const account of fs.readdirSync(data, { withFileTypes: true })) {
            const dir = join(data, account.name, 'extensions', ext);
            if (account.isDirectory() && exists(dir)) dirs.push(dir);
        }
    }
    return dirs.length ? [...new Set(dirs.map(dir => fs.realpathSync(dir)))] : [global];
}

async function install() {
    const root = findTavern();
    const yaml = createRequire(join(root, 'package.json'))('yaml');
    const configPath = path.resolve(root, process.argv[3] || 'config.yaml');
    const original = fs.readFileSync(configPath, 'utf8');
    const doc = yaml.parseDocument(original);
    if (doc.errors.length) throw Error('酒馆配置无法读取，请核对配置文件。');
    const config = doc.toJS();
    const plugins = join(root, 'plugins');
    const plan = [];
    const candidates = extensionDirs(root, config);
    const target = candidates.includes(bundled) ? bundled : candidates[0];
    if (candidates.length > 1 && !candidates.includes(bundled)) {
        throw Error('找到多个小手机。请运行需要跟随更新的那一份扩展里的 installer/install.cjs。');
    }
    fs.mkdirSync(target, { recursive:true });
    let source = target;
    let cloned;
    if (!exists(join(target, '.git'))) {
        // Convert a ZIP installation without deleting untracked personal files.
        cloned = fs.mkdtempSync(join(os.tmpdir(), 'st-pocket-phone-'));
        process.once('exit', () => fs.rmSync(cloned, {recursive:true, force:true}));
        execFileSync('git', ['clone', '--depth', '1', repository, cloned], {stdio:'inherit'});
        source = cloned;
        collect(source, target, plan);
    }
    const upstream = git(source, 'config', '--local', '--get', 'remote.origin.url');
    if (![repository, repository + '.git', 'git@github.com:vpocket-99/st-pocket-phone.git'].includes(upstream)) {
        throw Error('当前小手机的 Git 来源与原发布仓库不符。');
    }
    const releaseFile = join(source, 'server', 'speech-signature.json');
    if (!exists(releaseFile)) throw Error('请先把原链接的小手机更新到支持联动更新的版本。');
    const publicKey = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAZn2viPVAJHtIGFKtZn0/Ixlark9bFPoghR0v4HFOflI=
-----END PUBLIC KEY-----
`;
    const meta = JSON.parse(fs.readFileSync(releaseFile));
    const code = fs.readFileSync(join(source, 'server', plugin + '.mjs'));
    const signed = Buffer.concat([Buffer.from('pocket-phone-speech/' + meta.revision + '\n'), code]);
    if (!Number.isSafeInteger(meta.revision) || meta.revision < 1 ||
        !verify(null, signed, publicKey, Buffer.from(meta.signature, 'base64'))) throw Error('转发版本签名无效。');
    const local = join(plugins, '.pocket-phone-speech');
    const registration = join(local, 'installation.json');
    if (exists(registration) && JSON.parse(fs.readFileSync(registration)).publicKey !== publicKey) {
        throw Error('发布公钥已变化，请核对发布者。');
    }
    plan.push({ to:registration, bytes:Buffer.from(JSON.stringify({ directory:target, publicKey })) });
    const relay = plugin + '.mjs';
    const loader = fs.readFileSync(join(source, 'server', 'speech-loader.mjs'));
    if (createHash('sha256').update(loader).digest('hex') !== '126d6016ed245fc942723267b33f9298527a71fd5af59c468e368639ea3fa3bd') {
        throw Error('首次安装模块与安装脚本版本不符，请使用同一版。');
    }
    plan.push({ bytes:loader, to:join(plugins, relay) });
    const originPath = join(plugins, plugin + '.json');
    const defaultOrigin = { origin:'https://api.aiproxy.7verse.ai' };
    if (!exists(originPath)) plan.push({ to:originPath, bytes: Buffer.from(JSON.stringify(defaultOrigin)) });
    const origin = (exists(originPath) ? JSON.parse(fs.readFileSync(originPath)) : defaultOrigin).origin;
    if (new URL(origin).origin !== origin || !origin.startsWith('https://')) throw Error('语音转发域名配置无效。');

    if (config.enableServerPlugins !== true) {
        const other = exists(plugins) ? fs.readdirSync(plugins, { withFileTypes: true }).filter(e =>
            !e.name.startsWith('.') && e.name !== relay && (e.isDirectory() || /\.(?:cjs|mjs|js)$/.test(e.name))) : [];
        if (other.length) {
            console.log('这台酒馆还装有以下服务端插件，启用服务端插件时也会加载它们：', other.map(e => e.name).join('、'));
            if (!process.stdin.isTTY) throw Error('请在交互终端运行以确认启用这些已安装的插件。');
            const reader = createInterface({ input: process.stdin, output: process.stdout });
            try {
                if ((await reader.question('确认启用？[y/N] ')).trim().toLowerCase() !== 'y') return;
            } finally { reader.close(); }
        }
        const flag = doc.get('enableServerPlugins', true);
        let updated;
        if (flag && yaml.isScalar(flag) && flag.range) {
            updated = original.slice(0, flag.range[0]) + 'true' + original.slice(flag.range[1]);
        } else if (!flag) {
            updated = original.trimEnd() + '\nenableServerPlugins: true\n';
        } else throw Error('无法识别 enableServerPlugins 配置。');
        if (yaml.parse(updated).enableServerPlugins !== true) throw Error('无法更新服务端插件开关。');
        plan.push({ to: configPath, bytes: Buffer.from(updated) });
    }

    // Stage on the destination filesystem and publish the config last.
    const staged = [];
    let stagedGit;
    let installedGit = false;
    const lock = join(root, '.pocket-phone-install.lock');
    const handle = fs.openSync(lock, 'wx', 0o600);
    try {
        if (cloned) {
            stagedGit = join(target, '.pocket-phone-git-' + randomUUID());
            fs.cpSync(join(cloned, '.git'), stagedGit, { recursive:true, errorOnExist:true, force:false });
        }
        for (const { from, to, bytes } of plan) {
            if (from && exists(to) && ['预设','表情包示例'].includes(path.relative(source, from).split(path.sep)[0])) continue;
            const data = bytes || fs.readFileSync(from);
            fs.mkdirSync(path.dirname(to), { recursive: true });
            const info = fs.lstatSync(to, { throwIfNoEntry: false });
            if (info && !info.isFile()) throw Error('目标并非普通文件：' + to);
            if (info && fs.readFileSync(to).equals(data)) continue;
            const temp = to + '.' + randomUUID() + '.tmp';
            const item = { to, temp, backup: info ? temp + '.previous' : null, done: false };
            staged.push(item);
            fs.writeFileSync(temp, data, { flag: 'wx', mode: info ? info.mode & 0o777 : 0o644 });
            if (info) fs.copyFileSync(to, item.backup, fs.constants.COPYFILE_EXCL);
        }
        if (fs.readFileSync(configPath, 'utf8') !== original) throw Error('酒馆配置刚被修改，请重新运行安装器。');
        if (stagedGit) {
            fs.renameSync(stagedGit, join(target, '.git'));
            installedGit = true;
        }
        for (const item of staged) {
            fs.renameSync(item.temp, item.to);
            item.done = true;
        }
    } catch (error) {
        if (installedGit) fs.renameSync(join(target, '.git'), stagedGit);
        for (const item of [...staged].reverse()) {
            if (!item.done) continue;
            if (item.backup) fs.renameSync(item.backup, item.to);
            else fs.unlinkSync(item.to);
        }
        throw error;
    } finally {
        for (const item of staged) {
            for (const file of [item.temp, item.backup]) if (file && exists(file)) fs.unlinkSync(file);
        }
        if (stagedGit) fs.rmSync(stagedGit, {recursive:true, force:true});
        fs.closeSync(handle);
        fs.unlinkSync(lock);
    }
    console.log('首次设置完成。请重启这台酒馆一次。今后在酒馆更新小手机并刷新页面，转发会随下一次语音请求加载。');
    console.log('语音转发地址：' + origin);
}

install().catch(error => {
    console.error('安装未完成。' + error.message);
    process.exitCode = 1;
});
