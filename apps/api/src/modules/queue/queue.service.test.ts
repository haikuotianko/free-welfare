import { describe, expect, it, vi } from 'vitest';
import { QueueService } from './queue.service';

function scriptsFixture() {
  return [
    {
      id: 'script-1',
      name: '每日签到',
      siteId: 'site-1',
      cron: '0 8 * * *',
      timezone: 'Asia/Shanghai',
      nextRunAt: new Date('2026-12-01T00:00:00.000Z'),
      site: {
        name: '应用 A',
        siteAccounts: [
          {
            id: 'site-account-1',
            wechatAccount: {
              id: 'account-1',
              displayName: '张三',
              alias: null,
              timeOffsetMinutes: 0,
            },
          },
          {
            id: 'site-account-2',
            wechatAccount: {
              id: 'account-2',
              displayName: '李四',
              alias: '小号',
              timeOffsetMinutes: 5,
            },
          },
        ],
      },
    },
    {
      id: 'script-2',
      name: '积分任务',
      siteId: 'site-2',
      cron: '30 9 * * *',
      timezone: 'Asia/Shanghai',
      nextRunAt: new Date('2026-12-01T01:00:00.000Z'),
      site: {
        name: '应用 B',
        siteAccounts: [
          {
            id: 'site-account-3',
            wechatAccount: {
              id: 'account-1',
              displayName: '张三',
              alias: null,
              timeOffsetMinutes: 0,
            },
          },
        ],
      },
    },
  ];
}

function createService(scripts = scriptsFixture()) {
  const prisma = {
    client: {
      siteScript: {
        findMany: vi.fn(async () => scripts),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
    },
  };
  const service = new QueueService(prisma as never);
  return { service, prisma };
}

describe('QueueService missed schedules', () => {
  it('按账号汇总错过的脚本', async () => {
    const { service } = createService();
    const result = await service.checkMissed();

    expect(result.totalScripts).toBe(2);
    expect(result.totalRuns).toBe(3);
    expect(result.accounts).toEqual([
      expect.objectContaining({ accountName: '张三', count: 2 }),
      expect.objectContaining({ accountName: '小号', count: 1 }),
    ]);
  });

  it('指定账号时只检查该账号', async () => {
    const { service } = createService();
    const result = await service.checkMissed('account-1');

    expect(result.accounts).toHaveLength(1);
    expect(result.accounts[0]).toMatchObject({ accountId: 'account-1', count: 2 });
    expect(result.totalRuns).toBe(2);
  });

  it('补跑时认领脚本并按账号入队', async () => {
    const { service, prisma } = createService();
    const enqueue = vi.fn(async () => ({ id: 'run' }));
    (service as unknown as { enqueue: typeof enqueue }).enqueue = enqueue;

    const result = await service.catchUpMissed('account-1');

    expect(result.queued).toBe(2);
    expect(result.failed).toBe(0);
    expect(prisma.client.siteScript.updateMany).toHaveBeenCalledTimes(2);
    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ siteAccountId: 'site-account-1' }),
    );
  });

  it('新绑定账号时补跑当天已经错过的计划', async () => {
    const { service, enqueue } = createCatchUpService([]);
    const result = await service.catchUpNewBinding('site-1', 'site-account-1');

    expect(result.queued).toBe(1);
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ siteScriptId: 'script-1', siteAccountId: 'site-account-1' }),
    );
  });

  it('账号今天已经运行过则不再补跑', async () => {
    const { service, enqueue } = createCatchUpService([{ createdAt: new Date() }]);
    const result = await service.catchUpNewBinding('site-1', 'site-account-1');

    expect(result.queued).toBe(0);
    expect(enqueue).not.toHaveBeenCalled();
  });
});

function createCatchUpService(runs: Array<{ createdAt: Date }>) {
  const now = new Date();
  const prisma = {
    client: {
      siteAccount: {
        findUnique: vi.fn(async () => ({
          siteId: 'site-1',
          disabled: false,
          wechatAccount: { disabled: false, timeOffsetMinutes: 0 },
        })),
      },
      siteScript: {
        findMany: vi.fn(async () => [
          {
            id: 'script-1',
            cron: '0 8 * * *',
            timezone: 'Asia/Shanghai',
            lastRunAt: now,
            nextRunAt: new Date(now.getTime() + 86_400_000),
          },
        ]),
      },
      run: {
        findMany: vi.fn(async () => runs),
      },
    },
  };
  const service = new QueueService(prisma as never);
  const enqueue = vi.fn(async () => ({ id: 'run' }));
  (service as unknown as { enqueue: typeof enqueue }).enqueue = enqueue;
  return { service, enqueue };
}
