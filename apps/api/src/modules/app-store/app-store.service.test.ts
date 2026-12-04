import { describe, expect, it } from 'vitest';
import { AppStoreService } from './app-store.service';

function createService(install: () => Promise<unknown>, update: () => Promise<unknown>) {
  const prisma = {
    client: {
      scriptSource: {
        findUnique: async () => ({ id: 'source-1', name: '测试源' }),
      },
      sourceApp: {
        findMany: async () => [
          { id: 'app-1', key: 'alpha', name: 'Alpha 应用' },
          { id: 'app-2', key: 'beta', name: 'Beta 应用' },
        ],
      },
    },
  };
  const service = new AppStoreService(prisma as never, {} as never, {} as never, {} as never);
  (service as unknown as { install: typeof install }).install = install;
  (service as unknown as { update: typeof update }).update = update;
  return service;
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('AppStoreService sync jobs', () => {
  it('记录每个应用的下载结果和日志', async () => {
    const service = createService(
      async () => ({ files: ['index.js', 'sign-in.js'], scripts: 2 }),
      async () => {
        throw new Error('网络中断');
      },
    );

    const created = await service.startSyncJob({
      sourceId: 'source-1',
      apps: [
        { key: 'alpha', status: 'new' },
        { key: 'beta', status: 'updated' },
      ],
    });
    await settle();

    const job = service.getSyncJob(created.id);
    expect(job.status).toBe('partial');
    expect(job.completed).toBe(2);
    expect(job.succeeded).toBe(1);
    expect(job.failed).toBe(1);
    expect(job.items[0]).toMatchObject({ status: 'succeeded', scripts: 2, files: 2 });
    expect(job.items[1]).toMatchObject({ status: 'failed', message: '网络中断' });
    expect(job.logs.some((log) => log.level === 'success')).toBe(true);
    expect(job.logs.some((log) => log.level === 'error')).toBe(true);
    expect(service.listSyncJobs()[0]).toMatchObject({ id: created.id, total: 2 });
  });

  it('拒绝同一应用源的并发任务', async () => {
    const pending: { release?: () => void } = {};
    const service = createService(
      () => new Promise((resolve) => {
        pending.release = () => resolve({ files: ['index.js'], scripts: 1 });
      }),
      async () => ({ files: [], scripts: 0 }),
    );

    await service.startSyncJob({
      sourceId: 'source-1',
      apps: [{ key: 'alpha', status: 'new' }],
    });

    await expect(
      service.startSyncJob({
        sourceId: 'source-1',
        apps: [{ key: 'beta', status: 'updated' }],
      }),
    ).rejects.toMatchObject({ code: 'sync_job_running' });

    pending.release?.();
    await settle();
  });
});
