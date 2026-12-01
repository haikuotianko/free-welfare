'use strict';

/**
 * 批量解包本机微信缓存中的小程序 wxapkg。
 *
 * 用法（在仓库根目录）：
 *   node analysis/tools/unpack/unpack-cached-apps.cjs
 *   node analysis/tools/unpack/unpack-cached-apps.cjs --keys camel,sf,jsb
 *   node analysis/tools/unpack/unpack-cached-apps.cjs --limit 10
 *   node analysis/tools/unpack/unpack-cached-apps.cjs --force --keys qmsd
 *
 * 行为：
 *   - 扫描 data/apps/<key>/app.json 的 appId；
 *   - 在本机微信 applet/packages/<appId> 下选择总大小最大的版本；
 *   - 复制全部 .wxapkg 到 analysis/packages/<key>/raw；
 *   - 从 analysis/tools/unpack 目录调用 KillWxapkg，输出到 analysis/packages/<key>/unpacked；
 *   - 已存在含 .js 的 unpacked 默认跳过；
 *   - 每个应用的输出写入 analysis/packages/<key>/unpack.log；
 *   - 结果写入 analysis/packages/unpack-summary.json。
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const TOOL_DIR = __dirname;
const ROOT = path.resolve(TOOL_DIR, '..', '..', '..');
const APPS_DIR = path.join(ROOT, 'data', 'apps');
const PACKAGES_DIR = path.join(ROOT, 'analysis', 'packages');
const CACHE_ROOT = path.join(os.homedir(), 'AppData', 'Roaming', 'Tencent', 'xwechat', 'radium', 'users');
const KILL_WXAPKG = path.join(TOOL_DIR, 'bin', 'KillWxapkg.exe');

function parseArgs(argv) {
  const options = { keys: [], limit: 0, force: false, dryRun: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`${arg} 缺少参数`);
      index += 1;
      return value;
    };
    switch (arg) {
      case '--keys':
        options.keys = next().split(',').map((value) => value.trim()).filter(Boolean);
        break;
      case '--limit':
        options.limit = Number(next());
        break;
      case '--force':
        options.force = true;
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      case '--help':
      case '-h':
        console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0] + '*/');
        process.exit(0);
        break;
      default:
        throw new Error(`未知参数：${arg}`);
    }
  }
  return options;
}

function cacheUsers() {
  if (!fs.existsSync(CACHE_ROOT)) return [];
  return fs.readdirSync(CACHE_ROOT).filter((name) => {
    try { return fs.statSync(path.join(CACHE_ROOT, name)).isDirectory(); } catch { return false; }
  });
}

function findCachedPackage(appId, users) {
  let best = null;
  for (const user of users) {
    const base = path.join(CACHE_ROOT, user, 'applet', 'packages', appId);
    if (!fs.existsSync(base)) continue;
    for (const version of fs.readdirSync(base)) {
      const dir = path.join(base, version);
      let stat;
      try { stat = fs.statSync(dir); } catch { continue; }
      if (!stat.isDirectory()) continue;
      const files = fs.readdirSync(dir).filter((name) => name.endsWith('.wxapkg'));
      if (!files.length) continue;
      const size = files.reduce((sum, name) => sum + fs.statSync(path.join(dir, name)).size, 0);
      if (!best || size > best.size) best = { dir, files, size, version };
    }
  }
  return best;
}

function countJs(dir) {
  if (!fs.existsSync(dir)) return 0;
  try {
    return fs.readdirSync(dir, { recursive: true }).filter((name) => String(name).endsWith('.js')).length;
  } catch {
    return 0;
  }
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(KILL_WXAPKG)) throw new Error(`找不到 KillWxapkg：${KILL_WXAPKG}`);
  const users = cacheUsers();
  if (!users.length) throw new Error(`模板微信目录不存在或没有用户：${CACHE_ROOT}`);

  const apps = [];
  for (const key of fs.readdirSync(APPS_DIR)) {
    if (options.keys.length && !options.keys.includes(key)) continue;
    const manifestPath = path.join(APPS_DIR, key, 'app.json');
    if (!fs.existsSync(manifestPath)) continue;
    let app;
    try { app = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch { continue; }
    if (!app.appId) continue;
    const cached = findCachedPackage(app.appId, users);
    const unpackedDir = path.join(PACKAGES_DIR, key, 'unpacked');
    const js = countJs(unpackedDir);
    apps.push({ key, name: app.name, appId: app.appId, cached, unpackedDir, js });
  }

  const targets = apps.filter((app) => {
    if (!app.cached) return false;
    if (!options.force && app.js > 0) return false;
    return true;
  });

  console.log(
    `应用=${apps.length}，缓存=${apps.filter((app) => app.cached).length}，` +
      `已解包=${apps.filter((app) => app.js > 0).length}，本次目标=${targets.length}`,
  );
  for (const app of targets) {
    if (!app.cached) continue;
    console.log(
      `${app.key}\t${app.cached.files} files\t${(app.cached.size / 1024 / 1024).toFixed(1)} MB\t` +
        `v${app.cached.version}\tcurrent_js=${app.js}`,
    );
  }
  if (options.dryRun) return;

  fs.mkdirSync(PACKAGES_DIR, { recursive: true });
  const summaryPath = path.join(PACKAGES_DIR, 'unpack-summary.json');
  const summary = fs.existsSync(summaryPath)
    ? JSON.parse(fs.readFileSync(summaryPath, 'utf8'))
    : [];
  const startedAt = new Date();

  let processed = 0;
  for (const app of targets) {
    if (options.limit && processed >= options.limit) break;
    processed += 1;
    const rawDir = path.join(PACKAGES_DIR, app.key, 'raw');
    fs.mkdirSync(rawDir, { recursive: true });
    for (const file of app.cached.files) {
      fs.copyFileSync(path.join(app.cached.dir, file), path.join(rawDir, file));
    }
    const files = app.cached.files
      .slice()
      .sort()
      .map((name) => path.join(rawDir, name));
    const logPath = path.join(PACKAGES_DIR, app.key, 'unpack.log');
    const outputDir = app.unpackedDir;
    const started = Date.now();
    console.log(`\n[${processed}] ${app.key} (${app.name}) -> ${files.length} packages`);
    const logFd = fs.openSync(logPath, 'w');
    let result;
    try {
      result = spawnSync(
        KILL_WXAPKG,
        [
          `-id=${app.appId}`,
          `-in=${files.join(',')}`,
          `-out=${outputDir}`,
          '-restore',
          '-pretty',
          '-noClean',
        ],
        {
          cwd: TOOL_DIR,
          stdio: ['ignore', logFd, logFd],
          timeout: 30 * 60 * 1000,
        },
      );
    } finally {
      fs.closeSync(logFd);
    }
    const js = countJs(outputDir);
    const status = result.status === 0 && js > 0 ? 'ok' : 'failed';
    const record = {
      key: app.key,
      name: app.name,
      appId: app.appId,
      version: app.cached.version,
      packages: files.length,
      sizeMB: Number((app.cached.size / 1024 / 1024).toFixed(1)),
      js,
      status,
      exitCode: result.status,
      durationMs: Date.now() - started,
      finishedAt: new Date().toISOString(),
    };
    summary.push(record);
    fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), 'utf8');
    console.log(
      `  ${status} js=${js} exit=${result.status} ${((Date.now() - started) / 1000).toFixed(1)}s` +
        (status === 'failed' ? `  log=${logPath}` : ''),
    );
  }

  const ok = summary.filter((item) => item.finishedAt >= startedAt.toISOString() && item.status === 'ok').length;
  const failed = summary.filter((item) => item.finishedAt >= startedAt.toISOString() && item.status === 'failed').length;
  console.log(`\n完成：ok=${ok} failed=${failed}，汇总：${summaryPath}`);
}

main();
