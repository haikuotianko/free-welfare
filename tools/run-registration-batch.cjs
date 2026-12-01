#!/usr/bin/env node
'use strict';

/**
 * 批量执行注册/签到脚本。
 *
 * 默认行为：
 *   1. 遍历所有应用（Site）；
 *   2. 有启用中的 register 脚本时优先执行注册；
 *   3. 没有注册脚本时，回退执行签到脚本一次，用于发现仍能在签到流程里自动注册的应用；
 *   4. 统一使用微信账号 `l`（我的小号），缺失时自动绑定；
 *   5. 串行执行，避免触发风控；结果实时写入 data/reports/。
 *
 * 用法：
 *   node --env-file=.env tools/run-registration-batch.cjs
 *   node --env-file=.env tools/run-registration-batch.cjs --register-only
 *   node --env-file=.env tools/run-registration-batch.cjs --site nice,roki --limit 2
 *   node --env-file=.env tools/run-registration-batch.cjs --dry-run
 *
 * 可选参数：
 *   --register-only       只跑有注册脚本的应用，不跑签到兜底
 *   --no-bind             不为缺失的应用自动绑定 `l`
 *   --site a,b,c          只处理指定应用
 *   --limit N             最多实际执行 N 个脚本
 *   --timeout-ms N        单次运行超时（默认 180000）
 *   --retries N           失败重试次数（默认 1，仅重试 worker_restarted/超时）
 *   --delay-ms N          每个应用之间的间隔（默认 1500）
 *   --dry-run             只打印将要执行的目标，不发请求
 */

const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, createHash } = require('node:crypto');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..');
const requireDb = createRequire(path.join(ROOT, 'packages', 'db', 'package.json'));
const { PrismaClient } = requireDb('@prisma/client');
const prisma = new PrismaClient();

const TERMINAL = new Set(['succeeded', 'failed', 'canceled']);

function parseArgs(argv) {
  const options = {
    account: process.env.REGISTER_ACCOUNT || 'l',
    apiBase: process.env.API_BASE_URL || 'http://localhost:3000',
    fallbackSignin: true,
    bind: true,
    sites: [],
    limit: 0,
    timeoutMs: 180_000,
    pollMs: 2_000,
    retries: 1,
    delayMs: 1_500,
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`${arg} 缺少参数`);
      i += 1;
      return value;
    };
    switch (arg) {
      case '--register-only':
        options.fallbackSignin = false;
        break;
      case '--no-bind':
        options.bind = false;
        break;
      case '--site':
        options.sites = next()
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean);
        break;
      case '--limit':
        options.limit = Number(next());
        break;
      case '--timeout-ms':
        options.timeoutMs = Number(next());
        break;
      case '--retries':
        options.retries = Number(next());
        break;
      case '--delay-ms':
        options.delayMs = Number(next());
        break;
      case '--api-base':
        options.apiBase = next();
        break;
      case '--account':
        options.account = next();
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

  if (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0) {
    throw new Error('--timeout-ms 必须是正数');
  }
  if (!Number.isFinite(options.limit) || options.limit < 0) {
    throw new Error('--limit 必须是非负数');
  }
  return options;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function isRegisterScript(script) {
  return (
    script.filePath === 'register.js' ||
    (Array.isArray(script.capabilities) && script.capabilities.includes('register'))
  );
}

function isSignInScript(script) {
  return Array.isArray(script.capabilities) && script.capabilities.includes('sign_in');
}

function classify(mode, run) {
  if (run.status !== 'succeeded') {
    if (run.status === 'timeout') return 'timeout';
    if (run.errorCode === 'manual_required') return 'needs_register';
    return run.status;
  }
  const message = String((run.summary && run.summary.message) || '');
  if (/注册成功|入会成功|绑定成功|注册.*成功/.test(message)) return 'registered';
  if (/已注册|无需重复|已经注册/.test(message)) return 'already';
  if (mode === 'register') return 'register_succeeded';
  return 'signin_succeeded';
}

function messageOf(run) {
  return String(
    (run && run.summary && run.summary.message) ||
      (run && run.errorMessage) ||
      (run && run.errorCode) ||
      '',
  );
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  const account = await prisma.wechatAccount.findFirst({
    where: { displayName: options.account },
  });
  if (!account) throw new Error(`未找到微信账号：${options.account}`);
  if (account.disabled) throw new Error(`微信账号 ${options.account} 已停用`);

  const sites = await prisma.site.findMany({
    include: {
      scripts: { orderBy: { createdAt: 'asc' } },
      siteAccounts: true,
    },
    orderBy: { key: 'asc' },
  });

  const targets = [];
  for (const site of sites) {
    if (options.sites.length && !options.sites.includes(site.key)) continue;

    const registerScript = site.scripts.find(
      (script) => script.enabled && isRegisterScript(script),
    );
    const disabledRegister = site.scripts.find(
      (script) => !script.enabled && isRegisterScript(script),
    );
    const signInScript = site.scripts.find(
      (script) => script.enabled && isSignInScript(script),
    );

    if (registerScript) {
      targets.push({ site, mode: 'register', script: registerScript });
    } else if (disabledRegister) {
      targets.push({ site, mode: 'skipped', reason: 'register_disabled', script: null });
    } else if (options.fallbackSignin && signInScript) {
      targets.push({ site, mode: 'signin', script: signInScript });
    } else {
      targets.push({ site, mode: 'skipped', reason: 'no_register_script', script: null });
    }
  }

  const runnable = targets.filter((target) => target.script);
  console.log(
    `应用：${sites.length}，本次处理：${targets.length}，可执行脚本：${runnable.length}` +
      `（注册 ${runnable.filter((t) => t.mode === 'register').length}，签到兜底 ${runnable.filter((t) => t.mode === 'signin').length}）`,
  );

  if (options.dryRun) {
    for (const target of targets) {
      const label = target.script
        ? `${target.mode}:${target.script.filePath}`
        : `skipped:${target.reason}`;
      console.log(`${target.site.key}\t${label}`);
    }
    return;
  }

  const admin = await prisma.admin.findFirst({
    where: { disabled: false },
    orderBy: { createdAt: 'asc' },
  });
  if (!admin) throw new Error('没有可用的管理员账号');

  const token = randomBytes(32).toString('base64url');
  const tokenHash = sha256(token);
  const session = await prisma.session.create({
    data: {
      adminId: admin.id,
      tokenHash,
      expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
      userAgent: 'registration-batch',
    },
  });

  const apiBase = options.apiBase.replace(/\/$/, '');
  async function api(pathname, init = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const response = await fetch(apiBase + pathname, {
        method: init.method || 'GET',
        headers: {
          'content-type': 'application/json',
          cookie: `fw_session=${token}`,
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: controller.signal,
      });
      const text = await response.text();
      let data;
      try {
        data = text ? JSON.parse(text) : {};
      } catch (error) {
        data = { raw: text };
      }
      if (!response.ok) {
        const message =
          (data && (data.message || data.error)) ||
          (data && data.raw) ||
          `HTTP ${response.status}`;
        const failure = new Error(
          `${init.method || 'GET'} ${pathname} -> ${response.status}: ${
            typeof message === 'string' ? message : JSON.stringify(message)
          }`,
        );
        failure.status = response.status;
        failure.data = data;
        throw failure;
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  async function pollRun(runId) {
    const deadline = Date.now() + options.timeoutMs;
    let last = null;
    let consecutiveErrors = 0;
    while (Date.now() < deadline) {
      await sleep(options.pollMs);
      try {
        last = await api(`/api/v1/runs/${runId}`);
        consecutiveErrors = 0;
        if (TERMINAL.has(last.status)) return last;
      } catch (error) {
        consecutiveErrors += 1;
        if (consecutiveErrors >= 5) throw error;
      }
    }
    return last || { id: runId, status: 'timeout', errorCode: 'poll_timeout' };
  }

  async function execute(target, siteAccount) {
    let last = null;
    for (let attempt = 0; attempt <= options.retries; attempt += 1) {
      const created = await api(
        `/api/v1/sites/${target.site.id}/scripts/${target.script.id}/run`,
        { method: 'POST', body: { accountId: siteAccount.id } },
      );
      last = await pollRun(created.id);
      last.attempt = attempt + 1;
      const retryable =
        last.status === 'timeout' ||
        last.errorCode === 'worker_restarted' ||
        last.errorCode === 'poll_timeout';
      if (last.status === 'succeeded' || !retryable || attempt >= options.retries) return last;
      console.log(`  重试 ${target.site.key}（${last.status}/${last.errorCode}）`);
      await sleep(2_000);
    }
    return last;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const reportDir = path.join(ROOT, 'data', 'reports');
  const reportPath = path.join(reportDir, `registration-batch-${stamp}.json`);
  fs.mkdirSync(reportDir, { recursive: true });

  const report = {
    startedAt: new Date().toISOString(),
    finishedAt: null,
    apiBase,
    account: options.account,
    options: {
      fallbackSignin: options.fallbackSignin,
      bind: options.bind,
      limit: options.limit,
      timeoutMs: options.timeoutMs,
      retries: options.retries,
    },
    totals: { sites: sites.length, processed: 0, executed: 0 },
    counts: {},
    results: [],
  };

  function saveReport() {
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  }

  function record(result) {
    report.results.push(result);
    report.totals.processed += 1;
    report.counts[result.classification] = (report.counts[result.classification] || 0) + 1;
    saveReport();
  }

  let executed = 0;
  try {
    for (let index = 0; index < targets.length; index += 1) {
      const target = targets[index];
      const prefix = `[${index + 1}/${targets.length}] ${target.site.key}`;
      if (!target.script) {
        record({
          key: target.site.key,
          name: target.site.name,
          mode: target.mode,
          status: 'skipped',
          reason: target.reason,
          classification: 'skipped',
        });
        if (target.reason !== 'no_register_script') {
          console.log(`${prefix} 跳过：${target.reason}`);
        }
        continue;
      }

      const existingAccount = target.site.siteAccounts.find(
        (siteAccount) => siteAccount.wechatAccountId === account.id,
      );
      let siteAccount = existingAccount;
      if (!siteAccount) {
        if (!options.bind) {
          record({
            key: target.site.key,
            name: target.site.name,
            mode: target.mode,
            status: 'skipped',
            reason: 'account_not_bound',
            classification: 'skipped',
          });
          console.log(`${prefix} 跳过：未绑定 ${options.account}`);
          continue;
        }
        siteAccount = await prisma.siteAccount.create({
          data: { siteId: target.site.id, wechatAccountId: account.id },
        });
        console.log(`${prefix} 已绑定 ${options.account}`);
      }
      if (siteAccount.disabled) {
        record({
          key: target.site.key,
          name: target.site.name,
          mode: target.mode,
          status: 'skipped',
          reason: 'account_disabled',
          classification: 'skipped',
        });
        console.log(`${prefix} 跳过：账号已停用`);
        continue;
      }
      if (options.limit && executed >= options.limit) {
        record({
          key: target.site.key,
          name: target.site.name,
          mode: target.mode,
          status: 'skipped',
          reason: 'limit_reached',
          classification: 'skipped',
        });
        continue;
      }

      executed += 1;
      report.totals.executed = executed;
      console.log(
        `${prefix} ${target.mode === 'register' ? '注册' : '签到兜底'}：${target.script.filePath}`,
      );
      const startedAt = Date.now();
      let run;
      try {
        run = await execute(target, siteAccount);
      } catch (error) {
        run = {
          status: 'failed',
          errorCode: 'request_error',
          errorMessage: error.message,
        };
      }
      const result = {
        key: target.site.key,
        name: target.site.name,
        mode: target.mode,
        script: target.script.filePath,
        siteAccountId: siteAccount.id,
        runId: run.id || null,
        status: run.status || 'failed',
        errorCode: run.errorCode || null,
        errorMessage: run.errorMessage || null,
        summary: run.summary || null,
        attempt: run.attempt || 1,
        durationMs: Date.now() - startedAt,
        classification: classify(target.mode, run),
      };
      record(result);
      console.log(
        `  ${result.classification}（${result.status}${
          result.errorCode ? `/${result.errorCode}` : ''
        }，${(result.durationMs / 1000).toFixed(1)}s）`,
      );
      if (options.delayMs > 0) await sleep(options.delayMs);
    }
  } finally {
    report.finishedAt = new Date().toISOString();
    saveReport();
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
  }

  console.log('\n完成。');
  console.log('报告：' + reportPath);
  console.log(JSON.stringify(report.counts, null, 2));
}

main()
  .catch((error) => {
    console.error(error && error.stack ? error.stack : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
