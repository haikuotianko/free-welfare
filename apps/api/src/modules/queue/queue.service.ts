import { Injectable } from '@nestjs/common';
import type { Prisma } from '@free-welfare/db';
import {
  QUEUE_SETTING_KEY,
  nextCronTime,
  normalizeQueueConfig,
  offsetNotBefore,
  readQueueConfig,
  type QueueConfig,
} from '@free-welfare/domain';
import { DEFAULT_TIMEZONE } from '@free-welfare/shared';
import { PrismaService } from '../../database/prisma.service';
import { AppError } from '../../common/app-error';

const ACTIVE_STATUSES = ['starting', 'running'];

function sameDayInZone(left: Date, right: Date, timeZone: string) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timeZone || DEFAULT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(left) === formatter.format(right);
}

export interface EnqueueInput {
  taskId?: string;
  siteScriptId?: string;
  siteId?: string;
  siteAccountId?: string;
  scriptVersionId?: string;
  input?: Prisma.InputJsonValue;
  notBefore?: Date | null;
}

export interface QueueTicket {
  /** 排队序号；立刻开始时为 0。 */
  position: number;
  /** 前方还有多少个排队任务。 */
  ahead: number;
  running: number;
  starting: number;
  queued: number;
  concurrency: number;
  perAccountConcurrency: number;
  perSiteConcurrency: number;
  willStartImmediately: boolean;
  startsAt: string | null;
}

@Injectable()
export class QueueService {
  private lock: Promise<void> = Promise.resolve();

  constructor(private readonly prisma: PrismaService) {}

  async getConfig(): Promise<QueueConfig> {
    const row = await this.prisma.client.setting.findUnique({
      where: { key: QUEUE_SETTING_KEY },
    });
    return readQueueConfig(row?.value);
  }

  async updateConfig(input: Partial<QueueConfig>): Promise<QueueConfig> {
    const current = await this.getConfig();
    const config = normalizeQueueConfig({
      concurrency: input.concurrency ?? current.concurrency,
      perAccountConcurrency:
        input.perAccountConcurrency ?? current.perAccountConcurrency,
      perSiteConcurrency: input.perSiteConcurrency ?? current.perSiteConcurrency,
      runTimeoutMinutes: input.runTimeoutMinutes ?? current.runTimeoutMinutes,
      maxQueueSize: input.maxQueueSize ?? current.maxQueueSize,
      runMissedSchedules: input.runMissedSchedules ?? current.runMissedSchedules,
    });
    await this.prisma.client.setting.upsert({
      where: { key: QUEUE_SETTING_KEY },
      create: {
        key: QUEUE_SETTING_KEY,
        value: config as unknown as Prisma.InputJsonValue,
      },
      update: { value: config as unknown as Prisma.InputJsonValue },
    });
    return config;
  }

  async checkMissed(accountId?: string) {
    const now = new Date();
    const scripts = await this.loadMissedScripts(now);
    const accounts = new Map<
      string,
      {
        accountId: string;
        accountName: string;
        count: number;
        scripts: Array<{
          scriptId: string;
          scriptName: string;
          siteId: string;
          siteName: string;
          cron: string;
          nextRunAt: string;
        }>;
      }
    >();
    const scriptIds = new Set<string>();

    for (const script of scripts) {
      for (const siteAccount of script.site.siteAccounts) {
        const account = siteAccount.wechatAccount;
        if (accountId && account.id !== accountId) continue;
        const entry = accounts.get(account.id) ?? {
          accountId: account.id,
          accountName: account.alias || account.displayName,
          count: 0,
          scripts: [],
        };
        entry.count += 1;
        entry.scripts.push({
          scriptId: script.id,
          scriptName: script.name,
          siteId: script.siteId,
          siteName: script.site.name,
          cron: script.cron,
          nextRunAt: script.nextRunAt?.toISOString() ?? now.toISOString(),
        });
        accounts.set(account.id, entry);
        scriptIds.add(script.id);
      }
    }

    const list = [...accounts.values()].sort(
      (a, b) => b.count - a.count || a.accountName.localeCompare(b.accountName, 'zh-CN'),
    );
    return {
      checkedAt: now.toISOString(),
      accountId: accountId ?? null,
      totalScripts: scriptIds.size,
      totalRuns: list.reduce((sum, item) => sum + item.count, 0),
      accounts: list,
    };
  }

  async catchUpMissed(accountId?: string) {
    const now = new Date();
    const scripts = await this.loadMissedScripts(now);
    const accounts = new Map<
      string,
      { accountId: string; accountName: string; queued: number; failed: number; scripts: number }
    >();
    let queued = 0;
    let failed = 0;

    for (const script of scripts) {
      const targets = script.site.siteAccounts.filter(
        (item) => !accountId || item.wechatAccount.id === accountId,
      );
      if (targets.length === 0) continue;

      let next: Date;
      try {
        next = nextCronTime(script.cron, now, script.timezone || DEFAULT_TIMEZONE);
      } catch {
        failed += targets.length;
        continue;
      }

      const claimed = await this.prisma.client.siteScript.updateMany({
        where: { id: script.id, nextRunAt: { lte: now } },
        data: { nextRunAt: next, lastRunAt: now },
      });
      if (claimed.count !== 1) continue;

      for (const siteAccount of targets) {
        const account = siteAccount.wechatAccount;
        const entry = accounts.get(account.id) ?? {
          accountId: account.id,
          accountName: account.alias || account.displayName,
          queued: 0,
          failed: 0,
          scripts: 0,
        };
        entry.scripts += 1;
        try {
          const offsetMinutes = account.timeOffsetMinutes ?? 0;
          await this.enqueue({
            siteScriptId: script.id,
            siteId: script.siteId,
            siteAccountId: siteAccount.id,
            notBefore: offsetNotBefore(script.nextRunAt ?? now, offsetMinutes, now),
          });
          entry.queued += 1;
          queued += 1;
        } catch {
          entry.failed += 1;
          failed += 1;
        }
        accounts.set(account.id, entry);
      }
    }

    return {
      queued,
      failed,
      accounts: [...accounts.values()].sort(
        (a, b) => a.accountName.localeCompare(b.accountName, 'zh-CN'),
      ),
    };
  }

  /**
   * 新绑定账号时补跑当天已经错过的一次计划：
   * 只处理 nextRunAt 在未来（正常调度不会马上跑）、但今天的计划已经执行过的脚本。
   */
  async catchUpNewBinding(siteId: string, siteAccountId: string) {
    const now = new Date();
    const account = await this.prisma.client.siteAccount.findUnique({
      where: { id: siteAccountId },
      select: {
        siteId: true,
        disabled: true,
        wechatAccount: { select: { disabled: true, timeOffsetMinutes: true } },
      },
    });
    if (
      !account ||
      account.siteId !== siteId ||
      account.disabled ||
      account.wechatAccount.disabled
    ) {
      return { queued: 0, skipped: 0 };
    }

    const scripts = await this.prisma.client.siteScript.findMany({
      where: {
        siteId,
        enabled: true,
        cron: { not: '' },
        nextRunAt: { gt: now },
        lastRunAt: { not: null },
      },
      select: {
        id: true,
        cron: true,
        timezone: true,
        lastRunAt: true,
      },
    });

    let queued = 0;
    let skipped = 0;
    for (const script of scripts) {
      if (
        !script.lastRunAt ||
        !sameDayInZone(script.lastRunAt, now, script.timezone || DEFAULT_TIMEZONE)
      ) {
        skipped += 1;
        continue;
      }

      const existingRuns = await this.prisma.client.run.findMany({
        where: {
          siteScriptId: script.id,
          siteAccountId,
          createdAt: { gte: new Date(now.getTime() - 2 * 86_400_000) },
        },
        select: { createdAt: true },
      });
      if (
        existingRuns.some((run) =>
          sameDayInZone(run.createdAt, now, script.timezone || DEFAULT_TIMEZONE),
        )
      ) {
        skipped += 1;
        continue;
      }

      try {
        const offsetMinutes = account.wechatAccount.timeOffsetMinutes ?? 0;
        await this.enqueue({
          siteScriptId: script.id,
          siteId,
          siteAccountId,
          notBefore: offsetNotBefore(script.lastRunAt ?? now, offsetMinutes, now),
        });
        queued += 1;
      } catch {
        skipped += 1;
      }
    }

    return { queued, skipped };
  }

  private loadMissedScripts(now: Date) {
    return this.prisma.client.siteScript.findMany({
      where: { enabled: true, cron: { not: '' }, nextRunAt: { lte: now } },
      orderBy: { nextRunAt: 'asc' },
      select: {
        id: true,
        name: true,
        siteId: true,
        cron: true,
        timezone: true,
        nextRunAt: true,
        site: {
          select: {
            name: true,
            siteAccounts: {
              where: { disabled: false, wechatAccount: { disabled: false } },
              select: {
                id: true,
                wechatAccount: {
                  select: {
                    id: true,
                    displayName: true,
                    alias: true,
                    timeOffsetMinutes: true,
                  },
                },
              },
            },
          },
        },
      },
    });
  }

  async status() {
    const config = await this.getConfig();
    const now = new Date();
    const [running, starting, queued, waiting, next] = await Promise.all([
      this.prisma.client.run.count({ where: { status: 'running' } }),
      this.prisma.client.run.count({ where: { status: 'starting' } }),
      this.prisma.client.run.count({
        where: {
          status: 'queued',
          OR: [{ notBefore: null }, { notBefore: { lte: now } }],
        },
      }),
      this.prisma.client.run.count({
        where: { status: 'queued', notBefore: { gt: now } },
      }),
      this.prisma.client.run.findMany({
        where: { status: 'queued' },
        orderBy: { createdAt: 'asc' },
        take: 8,
        select: {
          id: true,
          createdAt: true,
          notBefore: true,
          site: { select: { name: true } },
          siteScript: { select: { name: true } },
          siteAccount: {
            select: { wechatAccount: { select: { displayName: true } } },
          },
          task: {
            select: {
              capability: true,
              binding: {
                select: {
                  site: { select: { name: true } },
                  siteAccount: {
                    select: { wechatAccount: { select: { displayName: true } } },
                  },
                },
              },
            },
          },
        },
      }),
    ]);
    return {
      config,
      active: { running, starting, queued, waiting },
      queue: next.map((run) => ({
        id: run.id,
        createdAt: run.createdAt,
        notBefore: run.notBefore,
        siteName:
          run.site?.name ?? run.task?.binding?.site?.name ?? '应用',
        scriptName:
          run.siteScript?.name ?? run.task?.capability ?? '任务',
        accountName:
          run.siteAccount?.wechatAccount?.displayName ??
          run.task?.binding?.siteAccount?.wechatAccount?.displayName ??
          '未知账号',
      })),
    };
  }

  /** 给运行详情返回实时的排队信息；非排队/启动状态返回 null。 */
  async describe(runId: string): Promise<QueueTicket | null> {
    const run = await this.prisma.client.run.findUnique({
      where: { id: runId },
      select: {
        status: true,
        createdAt: true,
        notBefore: true,
        siteScript: { select: { background: true } },
      },
    });
    if (!run || (run.status !== 'queued' && run.status !== 'starting')) {
      return null;
    }
    const background = Boolean(run.siteScript?.background);
    const config = await this.getConfig();
    const [active, queued] = await Promise.all([
      this.prisma.client.run.findMany({
        where: { status: { in: ACTIVE_STATUSES } },
        select: { status: true, siteScript: { select: { background: true } } },
      }),
      this.prisma.client.run.findMany({
        where: { status: 'queued' },
        select: {
          createdAt: true,
          siteScript: { select: { background: true } },
        },
      }),
    ]);
    const poolActive = active.filter(
      (item) => Boolean(item.siteScript?.background) === background,
    );
    const poolQueued = queued.filter(
      (item) => Boolean(item.siteScript?.background) === background,
    );
    const running = poolActive.filter((item) => item.status === 'running').length;
    const starting = poolActive.filter((item) => item.status === 'starting').length;
    const ahead = poolQueued.filter(
      (item) => item.createdAt.getTime() < run.createdAt.getTime(),
    ).length;
    const immediate = run.status === 'starting';
    return {
      position: immediate ? 0 : ahead + 1,
      ahead: immediate ? 0 : ahead,
      running,
      starting,
      queued: poolQueued.length,
      concurrency: config.concurrency,
      perAccountConcurrency: config.perAccountConcurrency,
      perSiteConcurrency: config.perSiteConcurrency,
      willStartImmediately: immediate,
      startsAt: immediate
        ? null
        : (run.notBefore?.toISOString() ?? null),
    };
  }

  /**
   * 所有运行记录的统一入口。
   * - 有容量且没有排队任务时直接进入 starting，由 worker 立即认领；
   * - 否则进入 queued，并返回排队序号、前方人数和预计开始时间。
   */
  enqueue(input: EnqueueInput) {
    return this.withLock(() => this.enqueueLocked(input));
  }

  private async enqueueLocked(input: EnqueueInput) {
    if (input.siteAccountId) {
      const siteAccount = await this.prisma.client.siteAccount.findUnique({
        where: { id: input.siteAccountId },
        select: {
          disabled: true,
          wechatAccount: { select: { disabled: true } },
        },
      });
      if (!siteAccount) {
        throw new AppError('not_found', '账号不存在', 404);
      }
      if (siteAccount.disabled) {
        throw new AppError('account_disabled', '该账号在此应用已禁用自动运行', 400);
      }
      if (siteAccount.wechatAccount.disabled) {
        throw new AppError('account_disabled', '该微信账号已停用，请先在账号页启用', 400);
      }
    }
    const config = await this.getConfig();
    const now = new Date();
    let background = false;
    if (input.siteScriptId) {
      const siteScript = await this.prisma.client.siteScript.findUnique({
        where: { id: input.siteScriptId },
        select: { background: true },
      });
      background = Boolean(siteScript?.background);
    }
    const [active, queued] = await Promise.all([
      this.prisma.client.run.findMany({
        where: { status: { in: ACTIVE_STATUSES } },
        select: {
          status: true,
          siteId: true,
          siteAccountId: true,
          siteScript: { select: { background: true } },
        },
      }),
      this.prisma.client.run.findMany({
        where: { status: 'queued' },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          createdAt: true,
          notBefore: true,
          siteScript: { select: { background: true } },
        },
      }),
    ]);
    const poolActive = active.filter(
      (run) => Boolean(run.siteScript?.background) === background,
    );
    const poolQueued = queued.filter(
      (run) => Boolean(run.siteScript?.background) === background,
    );

    const eligibleQueued = poolQueued.filter(
      (run) => !run.notBefore || run.notBefore.getTime() <= now.getTime(),
    ).length;
    const activeForAccount = input.siteAccountId
      ? poolActive.filter((run) => run.siteAccountId === input.siteAccountId).length
      : 0;
    const activeForSite = input.siteId
      ? poolActive.filter((run) => run.siteId === input.siteId).length
      : 0;
    const requestedNotBefore = input.notBefore ?? null;
    const requestEligible =
      !requestedNotBefore || requestedNotBefore.getTime() <= now.getTime();

    const hasCapacity =
      poolActive.length < config.concurrency &&
      activeForAccount < config.perAccountConcurrency &&
      (config.perSiteConcurrency === 0 ||
        !input.siteId ||
        activeForSite < config.perSiteConcurrency);
    const willStartImmediately =
      requestEligible && eligibleQueued === 0 && hasCapacity;

    if (
      !willStartImmediately &&
      config.maxQueueSize > 0 &&
      queued.length >= config.maxQueueSize
    ) {
      throw new AppError(
        'queue_full',
        `队列已满（上限 ${config.maxQueueSize}），请稍后再试`,
        429,
        {
          queued: queued.length,
          maxQueueSize: config.maxQueueSize,
          position: queued.length + 1,
        },
      );
    }

    const run = await this.prisma.client.run.create({
      data: {
        taskId: input.taskId,
        siteScriptId: input.siteScriptId,
        siteId: input.siteId,
        siteAccountId: input.siteAccountId,
        scriptVersionId: input.scriptVersionId,
        input: input.input,
        notBefore: requestedNotBefore ?? undefined,
        status: willStartImmediately ? 'starting' : 'queued',
      },
    });

    // 建好运行记录就先写一条日志，避免排队/启动阶段详情里一直是“暂无日志”。
    await this.prisma.client.runLog.create({
      data: {
        runId: run.id,
        level: 'info',
        message: willStartImmediately
          ? '已分配到执行槽位，等待 worker 启动'
          : `已加入执行队列，前方 ${poolQueued.length} 个任务`,
      },
    });

    const running = poolActive.filter((item) => item.status === 'running').length;
    const starting =
      poolActive.filter((item) => item.status === 'starting').length +
      (willStartImmediately ? 1 : 0);
    const ticket: QueueTicket = {
      position: willStartImmediately ? 0 : poolQueued.length + 1,
      ahead: willStartImmediately ? 0 : poolQueued.length,
      running,
      starting,
      queued: willStartImmediately ? poolQueued.length : poolQueued.length + 1,
      concurrency: config.concurrency,
      perAccountConcurrency: config.perAccountConcurrency,
      perSiteConcurrency: config.perSiteConcurrency,
      willStartImmediately,
      startsAt: willStartImmediately
        ? now.toISOString()
        : (requestedNotBefore?.toISOString() ?? null),
    };
    return { ...run, queue: ticket };
  }

  private async withLock<T>(fn: () => Promise<T>): Promise<T> {
    let release: () => void = () => undefined;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const previous = this.lock;
    this.lock = previous.then(() => next);
    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  }
}
