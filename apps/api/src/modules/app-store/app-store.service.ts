import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve, sep } from 'node:path';
import type { Prisma } from '@free-welfare/db';
import { CAPABILITIES, DEFAULT_TIMEZONE } from '@free-welfare/shared';
import { PrismaService } from '../../database/prisma.service';
import { AppError } from '../../common/app-error';
import { SecurityService } from '../../common/security.service';
import { siteDir } from '../../common/app-data';
import { readSourceBuffer } from '../../common/source-content';
import { ScriptsService } from '../scripts/scripts.service';
import { QueueService } from '../queue/queue.service';

const MAX_BUNDLE_BYTES = 4 * 1024 * 1024;
const MAX_FILES = 100;

type FileMap = Record<string, string>;

type ScriptMeta = {
  name?: string;
  file_path?: string;
  filePath?: string;
  description?: string;
  cron?: string;
  timezone?: string;
  args?: string;
  capabilities?: string[];
  enabled?: boolean;
  background?: boolean;
  timeout_minutes?: number | null;
  timeoutMinutes?: number | null;
};

type EnvMeta = {
  key?: string;
  description?: string;
  secret?: boolean;
  enabled?: boolean;
};

type RootUrlInput =
  | string
  | {
      id?: string;
      url?: string;
      purpose?: string;
      pathPrefix?: string;
      usedBy?: string[];
      required?: boolean;
    };

type AppManifest = {
  root_urls?: RootUrlInput[];
  scripts?: ScriptMeta[];
  env?: EnvMeta[];
  bundle_url?: string;
  files?: unknown;
  icon_url?: string;
  network_notes?: string;
  [key: string]: unknown;
};

type SyncJobAction = 'new' | 'updated';
type SyncJobStatus = 'queued' | 'running' | 'succeeded' | 'partial' | 'failed';
type SyncJobItemStatus = 'pending' | 'running' | 'succeeded' | 'failed';

type SyncJobItem = {
  key: string;
  name: string;
  action: SyncJobAction;
  status: SyncJobItemStatus;
  message?: string;
  files?: number;
  scripts?: number;
  startedAt?: string | null;
  finishedAt?: string | null;
};

type SyncJobLog = {
  at: string;
  level: 'info' | 'success' | 'error';
  message: string;
  appKey?: string;
};

export type SyncJob = {
  id: string;
  sourceId: string;
  sourceName: string;
  status: SyncJobStatus;
  total: number;
  completed: number;
  succeeded: number;
  failed: number;
  currentKey?: string | null;
  currentName?: string | null;
  items: SyncJobItem[];
  logs: SyncJobLog[];
  startedAt: string;
  finishedAt?: string | null;
};

export type SyncJobSummary = Omit<SyncJob, 'items' | 'logs'>;

function assertSafeKey(key: string): string {
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(key) || key.includes('..')) {
    throw new AppError('validation_failed', '应用 key 不合法', 400);
  }
  return key;
}

const ALLOWED_EXTENSIONS = /\.(js|ts|mjs|cjs|json|md|txt)$/i;

function normalizeFilePath(input: string): string {
  const value = String(input ?? '').replace(/\\/g, '/').trim().replace(/^\/+/, '');
  if (
    !value ||
    value.includes('\0') ||
    value.split('/').some((part) => part === '..') ||
    !ALLOWED_EXTENSIONS.test(value)
  ) {
    throw new AppError('validation_failed', '应用脚本路径不合法', 400);
  }
  return value;
}

function normalizeRootUrl(input: RootUrlInput): {
  id: string;
  url: string;
  purpose: string;
  pathPrefix: string;
  usedBy: string[];
  required: boolean;
} {
  const value = typeof input === 'string' ? input : input?.url;
  const raw = String(value ?? '').trim().replace(/\/+$/, '');
  if (!raw) throw new AppError('validation_failed', '根 URL 为空', 400);
  const url = /^https?:\/\//i.test(raw) ? raw : 'https://' + raw;
  const parsed = new URL(url);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppError('validation_failed', '根 URL 只支持 http(s)', 400);
  }
  return {
    id:
      (typeof input === 'object' && input?.id) ||
      url
        .replace(/^https?:\/\//i, '')
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase(),
    url,
    purpose: (typeof input === 'object' && input?.purpose) || '',
    pathPrefix: (typeof input === 'object' && input?.pathPrefix) || '',
    usedBy: Array.isArray((input as { usedBy?: string[] })?.usedBy)
      ? (input as { usedBy: string[] }).usedBy
      : [],
    required:
      typeof input === 'object' && input?.required !== undefined
        ? Boolean(input.required)
        : true,
  };
}

function normalizeFiles(payload: unknown): FileMap {
  const files: FileMap = {};
  const object =
    payload && typeof payload === 'object' && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : {};
  const source = object.files ?? object.scripts ?? payload;

  if (Array.isArray(source)) {
    for (const item of source) {
      if (!item || typeof item !== 'object') continue;
      const record = item as Record<string, unknown>;
      const filePath = String(record.path ?? record.filePath ?? record.file ?? '');
      const content = record.content;
      if (filePath && typeof content === 'string') files[filePath] = content;
    }
  } else if (source && typeof source === 'object') {
    for (const [filePath, content] of Object.entries(source)) {
      if (typeof content === 'string') files[filePath] = content;
    }
  }

  const normalized: FileMap = {};
  for (const [filePath, content] of Object.entries(files)) {
    const cleaned = normalizeFilePath(filePath.replace(/^scripts\//i, ''));
    normalized[cleaned] = content;
  }
  if (Object.keys(normalized).length === 0) {
    throw new AppError('bundle_invalid', '应用包没有可下载的脚本文件', 400);
  }
  if (Object.keys(normalized).length > MAX_FILES) {
    throw new AppError('bundle_invalid', `应用包文件数超过 ${MAX_FILES}`, 400);
  }
  return normalized;
}

function capabilitiesOf(input: string[] | undefined): string[] {
  if (!Array.isArray(input)) return [];
  const allowed = new Set<string>(CAPABILITIES);
  return [...new Set(input.filter((item) => allowed.has(item)))];
}

@Injectable()
export class AppStoreService {
  private readonly syncJobs = new Map<string, SyncJob>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly scripts: ScriptsService,
    private readonly security: SecurityService,
    private readonly queue: QueueService,
  ) {}

  sources() {
    return this.prisma.client.scriptSource.findMany({
      orderBy: { createdAt: 'asc' },
      include: { _count: { select: { apps: true, versions: true } } },
    });
  }

  createSource(input: {
    name: string;
    repoUrl: string;
    branch: string;
    indexUrl: string;
    trustLevel: string;
  }) {
    return this.scripts.createSource(input);
  }

  syncSource(id: string) {
    return this.scripts.syncSource(id);
  }

  testSource(indexUrl: string) {
    return this.scripts.testSource(indexUrl);
  }

  async removeSource(id: string) {
    const source = await this.prisma.client.scriptSource.findUnique({ where: { id } });
    if (!source) throw new AppError('not_found', '应用源不存在', 404);
    await this.prisma.client.scriptSource.delete({ where: { id } });
    return { ok: true };
  }

  async startSyncJob(input: {
    sourceId: string;
    apps: Array<{ key: string; status: SyncJobAction }>;
  }): Promise<SyncJob> {
    const source = await this.prisma.client.scriptSource.findUnique({
      where: { id: input.sourceId },
      select: { id: true, name: true },
    });
    if (!source) throw new AppError('not_found', '应用源不存在', 404);

    const running = [...this.syncJobs.values()].find(
      (job) => job.sourceId === source.id && ['queued', 'running'].includes(job.status),
    );
    if (running) {
      throw new AppError('sync_job_running', '该应用源已有同步任务在运行，请先查看当前任务', 409);
    }

    const seen = new Set<string>();
    const targets = input.apps.filter((item) => {
      if (seen.has(item.key)) return false;
      seen.add(item.key);
      return true;
    });
    if (targets.length === 0) {
      throw new AppError('validation_failed', '没有需要同步的应用', 400);
    }

    const sourceApps = await this.prisma.client.sourceApp.findMany({
      where: { sourceId: source.id, key: { in: targets.map((item) => item.key) } },
      select: { id: true, key: true, name: true },
    });
    const appByKey = new Map(sourceApps.map((app) => [app.key, app]));
    const items: SyncJobItem[] = targets.map((target) => ({
      key: target.key,
      name: appByKey.get(target.key)?.name ?? target.key,
      action: target.status,
      status: 'pending',
      startedAt: null,
      finishedAt: null,
    }));

    const job: SyncJob = {
      id: randomUUID(),
      sourceId: source.id,
      sourceName: source.name,
      status: 'queued',
      total: items.length,
      completed: 0,
      succeeded: 0,
      failed: 0,
      currentKey: null,
      currentName: null,
      items,
      logs: [],
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };
    this.syncJobs.set(job.id, job);
    this.appendSyncLog(
      job,
      'info',
      `已创建同步任务：${job.total} 个应用（${source.name}）`,
    );
    this.pruneSyncJobs();
    void this.runSyncJob(job, appByKey);
    return this.syncJobSnapshot(job);
  }

  listSyncJobs(): SyncJobSummary[] {
    return [...this.syncJobs.values()]
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .map((job) => this.syncJobSummary(job));
  }

  getSyncJob(id: string): SyncJob {
    const job = this.syncJobs.get(id);
    if (!job) throw new AppError('not_found', '同步任务不存在或已过期', 404);
    return this.syncJobSnapshot(job);
  }

  private async runSyncJob(
    job: SyncJob,
    appByKey: Map<string, { id: string; key: string; name: string }>,
  ) {
    job.status = 'running';
    this.appendSyncLog(job, 'info', '开始下载应用脚本…');

    for (let index = 0; index < job.items.length; index += 1) {
      const item = job.items[index];
      const app = appByKey.get(item.key);
      item.status = 'running';
      item.startedAt = new Date().toISOString();
      job.currentKey = item.key;
      job.currentName = item.name;
      this.appendSyncLog(
        job,
        'info',
        `[${index + 1}/${job.total}] 开始下载「${item.name}」`,
        item.key,
      );

      try {
        if (!app) {
          throw new AppError('not_found', '应用源中找不到该应用，请重新同步应用源', 404);
        }
        const result =
          item.action === 'new'
            ? await this.install(app.id, false, false, true)
            : await this.update(app.id, false, true);
        item.status = 'succeeded';
        item.files = result.files.length;
        item.scripts = result.scripts;
        job.succeeded += 1;
        this.appendSyncLog(
          job,
          'success',
          `完成「${item.name}」：${result.scripts} 个脚本、${result.files.length} 个文件`,
          item.key,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        item.status = 'failed';
        item.message = message;
        job.failed += 1;
        this.appendSyncLog(job, 'error', `失败「${item.name}」：${message}`, item.key);
      } finally {
        item.finishedAt = new Date().toISOString();
        job.completed += 1;
      }
    }

    job.currentKey = null;
    job.currentName = null;
    job.finishedAt = new Date().toISOString();
    job.status =
      job.failed === 0 ? 'succeeded' : job.succeeded > 0 ? 'partial' : 'failed';
    this.appendSyncLog(
      job,
      job.status === 'succeeded' ? 'success' : 'error',
      job.status === 'succeeded'
        ? `同步完成：${job.succeeded} 个应用成功`
        : `同步结束：成功 ${job.succeeded} 个，失败 ${job.failed} 个`,
    );
  }

  private appendSyncLog(
    job: SyncJob,
    level: SyncJobLog['level'],
    message: string,
    appKey?: string,
  ) {
    job.logs.push({ at: new Date().toISOString(), level, message, appKey });
    if (job.logs.length > 500) job.logs.splice(0, job.logs.length - 500);
  }

  private syncJobSummary(job: SyncJob): SyncJobSummary {
    return {
      id: job.id,
      sourceId: job.sourceId,
      sourceName: job.sourceName,
      status: job.status,
      total: job.total,
      completed: job.completed,
      succeeded: job.succeeded,
      failed: job.failed,
      currentKey: job.currentKey,
      currentName: job.currentName,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
    };
  }

  private syncJobSnapshot(job: SyncJob): SyncJob {
    return structuredClone(job);
  }

  private pruneSyncJobs() {
    if (this.syncJobs.size <= 20) return;
    const finished = [...this.syncJobs.values()]
      .filter((job) => !['queued', 'running'].includes(job.status))
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    while (this.syncJobs.size > 20 && finished.length > 0) {
      const oldest = finished.shift();
      if (oldest) this.syncJobs.delete(oldest.id);
    }
  }

  async apps(query: {
    q?: string;
    sourceId?: string;
    installed?: boolean;
    category?: string;
  }) {
    const where: Prisma.SourceAppWhereInput = {};
    if (query.sourceId) where.sourceId = query.sourceId;
    if (query.category) where.category = query.category;
    if (query.q) {
      const q = query.q.trim();
      if (q) {
        where.OR = [
          { name: { contains: q, mode: 'insensitive' } },
          { key: { contains: q, mode: 'insensitive' } },
          { appId: { contains: q, mode: 'insensitive' } },
          { description: { contains: q, mode: 'insensitive' } },
        ];
      }
    }

    const rows = await this.prisma.client.sourceApp.findMany({
      where,
      orderBy: [{ source: { createdAt: 'asc' } }, { name: 'asc' }],
      select: {
        id: true,
        key: true,
        name: true,
        appId: true,
        platform: true,
        description: true,
        iconUrl: true,
        pointsName: true,
        category: true,
        version: true,
        scriptCount: true,
        updatedAt: true,
        source: {
          select: {
            id: true,
            name: true,
            trustLevel: true,
            indexUrl: true,
            lastSyncedAt: true,
          },
        },
      },
    });

    const sites = await this.prisma.client.site.findMany({
      where: { key: { in: rows.map((row) => row.key) } },
      select: {
        id: true,
        key: true,
        name: true,
        iconUrl: true,
        sourceId: true,
        sourceAppKey: true,
        metadata: true,
      },
    });
    const byKey = new Map(sites.map((site) => [site.key, site]));

    const items = rows.map((row) => {
      const site = byKey.get(row.key) ?? null;
      const metadata =
        site?.metadata && typeof site.metadata === 'object'
          ? (site.metadata as Record<string, unknown>)
          : {};
      const installedVersion =
        typeof metadata.sourceVersion === 'string' ? metadata.sourceVersion : '';
      return {
        ...row,
        installed: Boolean(site),
        site: site
          ? {
              id: site.id,
              name: site.name,
              iconUrl: site.iconUrl,
              sourceId: site.sourceId,
              sourceAppKey: site.sourceAppKey,
            }
          : null,
        updateAvailable: Boolean(
          site &&
            row.version &&
            installedVersion &&
            installedVersion !== row.version,
        ),
      };
    });

    if (query.installed === true) return items.filter((item) => item.installed);
    if (query.installed === false) return items.filter((item) => !item.installed);
    return items;
  }

  async app(id: string) {
    const row = await this.prisma.client.sourceApp.findUnique({
      where: { id },
      include: { source: true },
    });
    if (!row) throw new AppError('not_found', '应用源条目不存在', 404);
    return row;
  }

  async install(
    id: string,
    bindAll = false,
    preserveUserConfig = false,
    enableScripts = false,
  ) {
    const app = await this.app(id);
    const manifest = (app.manifest ?? {}) as AppManifest;
    const key = assertSafeKey(app.key);
    const existing = await this.prisma.client.site.findUnique({ where: { key } });

    const files = await this.loadFiles(app, manifest);
    const scriptMeta = Array.isArray(manifest.scripts) ? manifest.scripts : [];
    const scriptEntries: ScriptMeta[] =
      scriptMeta.length > 0
        ? scriptMeta
        : Object.keys(files).map((filePath) => ({
            name: basename(filePath).replace(/\.[^.]+$/, ''),
            file_path: filePath,
            description: '',
            cron: '',
            timezone: DEFAULT_TIMEZONE,
            args: '',
            capabilities: [],
            enabled: false,
          }));

    for (const script of scriptEntries) {
      const filePath = normalizeFilePath(
        String(script.file_path ?? script.filePath ?? ''),
      );
      if (!files[filePath]) {
        throw new AppError(
          'bundle_invalid',
          `应用包缺少脚本文件：${filePath}`,
          400,
        );
      }
    }

    const rootUrls = (Array.isArray(manifest.root_urls) ? manifest.root_urls : [])
      .map((item) => normalizeRootUrl(item));
    const origins = [...new Set(rootUrls.map((item) => item.url))];
    const iconUrl =
      typeof manifest.icon_url === 'string' &&
      /^https?:\/\//i.test(manifest.icon_url)
        ? manifest.icon_url
        : null;

    const site = await this.prisma.client.site.upsert({
      where: { key },
      create: {
        key,
        name: app.name,
        platform: app.platform,
        appId: app.appId,
        iconUrl,
        description: app.description,
        pointsName: app.pointsName,
        scriptMode: 'platform',
        networkMode: 'whitelist',
        rootUrls: rootUrls as Prisma.InputJsonValue,
        allowedOrigins: origins,
        networkNotes: String(manifest.network_notes ?? ''),
        status: 'active',
        sourceId: app.sourceId,
        sourceAppKey: app.key,
        metadata: {
          sourceId: app.sourceId,
          sourceName: app.source.name,
          sourceKey: app.source.indexUrl,
          sourceAppKey: app.key,
          sourceVersion: app.version,
          installedAt: new Date().toISOString(),
        },
      },
      update: {
        name: app.name,
        platform: app.platform,
        appId: app.appId,
        iconUrl,
        description: app.description,
        pointsName: app.pointsName,
        networkMode: 'whitelist',
        rootUrls: rootUrls as Prisma.InputJsonValue,
        allowedOrigins: origins,
        networkNotes: String(manifest.network_notes ?? ''),
        sourceId: app.sourceId,
        sourceAppKey: app.key,
        metadata: {
          ...(existing?.metadata && typeof existing.metadata === 'object'
            ? (existing.metadata as Record<string, unknown>)
            : {}),
          sourceId: app.sourceId,
          sourceName: app.source.name,
          sourceKey: app.source.indexUrl,
          sourceAppKey: app.key,
          sourceVersion: app.version,
          updatedAt: new Date().toISOString(),
        } as Prisma.InputJsonValue,
      },
    });

    const scriptsDir = resolve(siteDir(site.key), 'scripts');
    for (const [filePath, content] of Object.entries(files)) {
      const full = resolve(scriptsDir, filePath);
      if (full !== scriptsDir && !full.startsWith(scriptsDir + sep)) {
        throw new AppError('validation_failed', '应用脚本路径越界', 400);
      }
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, content, 'utf8');
    }

    let envCount = 0;
    for (const item of Array.isArray(manifest.env) ? manifest.env : []) {
      const envKey = String(item.key ?? '').trim();
      if (!envKey) continue;
      const current = await this.prisma.client.siteEnvVar.findUnique({
        where: { siteId_key: { siteId: site.id, key: envKey } },
      });
      if (current) {
        await this.prisma.client.siteEnvVar.update({
          where: { id: current.id },
          data: {
            secret: item.secret !== undefined ? Boolean(item.secret) : current.secret,
            description: item.description || current.description,
            enabled:
              item.enabled !== undefined ? Boolean(item.enabled) : current.enabled,
          },
        });
      } else {
        await this.prisma.client.siteEnvVar.create({
          data: {
            siteId: site.id,
            key: envKey,
            valueEnc: this.security.encrypt(''),
            secret: item.secret !== false,
            description: item.description || '',
            enabled: item.enabled !== false,
          },
        });
      }
      envCount += 1;
    }

    const savedScripts = [];
    for (const script of scriptEntries) {
      const filePath = normalizeFilePath(
        String(script.file_path ?? script.filePath ?? ''),
      );
      const current = await this.prisma.client.siteScript.findFirst({
        where: { siteId: site.id, filePath },
      });
      const base = {
        name: script.name || basename(filePath).replace(/\.[^.]+$/, ''),
        description: script.description || '',
        capabilities: capabilitiesOf(script.capabilities),
        background: script.background === true,
        timeoutMinutes:
          script.timeout_minutes ?? script.timeoutMinutes ?? null,
        filePath,
      };
      const saved = current
        ? await this.prisma.client.siteScript.update({
            where: { id: current.id },
            data: preserveUserConfig
              ? {
                  name: base.name,
                  description: base.description,
                  capabilities: base.capabilities,
                  background: base.background,
                  timeoutMinutes: base.timeoutMinutes,
                }
              : {
                  ...base,
                  cron: script.cron || '',
                  timezone: script.timezone || DEFAULT_TIMEZONE,
                  args: script.args || '',
                  enabled: enableScripts && script.enabled === true,
                  nextRunAt: null,
                },
          })
        : await this.prisma.client.siteScript.create({
            data: {
              siteId: site.id,
              ...base,
              cron: script.cron || '',
              timezone: script.timezone || DEFAULT_TIMEZONE,
              args: script.args || '',
              enabled: enableScripts && script.enabled === true,
            },
          });
      savedScripts.push(saved);
    }

    const allScripts = await this.prisma.client.siteScript.findMany({
      where: { siteId: site.id },
      select: { capabilities: true },
    });
    const capabilities = [
      ...new Set(allScripts.flatMap((item) => item.capabilities)),
    ].sort();
    await this.prisma.client.site.update({
      where: { id: site.id },
      data: { capabilities },
    });

    let bound = 0;
    if (bindAll) {
      const accounts = await this.prisma.client.wechatAccount.findMany({
        where: { status: 'alive' },
        select: { id: true },
      });
      for (const account of accounts) {
        const existingBinding = await this.prisma.client.siteAccount.findUnique({
          where: {
            siteId_wechatAccountId: {
              siteId: site.id,
              wechatAccountId: account.id,
            },
          },
          select: { id: true },
        });
        const binding = await this.prisma.client.siteAccount.upsert({
          where: {
            siteId_wechatAccountId: {
              siteId: site.id,
              wechatAccountId: account.id,
            },
          },
          create: {
            siteId: site.id,
            wechatAccountId: account.id,
            status: 'active',
          },
          update: {},
        });
        if (!existingBinding) {
          try {
            await this.queue.catchUpNewBinding(site.id, binding.id);
          } catch (error) {
            console.error('catch up new site account failed', error);
          }
        }
        bound += 1;
      }
    }

    return {
      ok: true,
      appId: app.id,
      site: await this.prisma.client.site.findUnique({
        where: { id: site.id },
        include: {
          scripts: { orderBy: { createdAt: 'asc' } },
          envVars: {
            select: {
              id: true,
              key: true,
              description: true,
              secret: true,
              enabled: true,
            },
          },
        },
      }),
      created: !existing,
      files: Object.keys(files),
      scripts: savedScripts.length,
      envCount,
      bound,
    };
  }

  update(id: string, bindAll = false, enableScripts = false) {
    return this.install(id, bindAll, true, enableScripts);
  }

  private async loadFiles(
    app: { source: { indexUrl: string } },
    manifest: AppManifest,
  ): Promise<FileMap> {
    if (manifest.files) return normalizeFiles(manifest.files);
    if (typeof manifest.bundle_url !== 'string' || !manifest.bundle_url) {
      throw new AppError('bundle_missing', '应用没有 bundle_url', 400);
    }
    const buffer = await readSourceBuffer(manifest.bundle_url, app.source.indexUrl);
    if (buffer.length === 0 || buffer.length > MAX_BUNDLE_BYTES) {
      throw new AppError('bundle_invalid', '应用包为空或超过 4MB', 400);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, ''));
    } catch {
      throw new AppError('bundle_invalid', '应用包不是合法 JSON', 400);
    }
    return normalizeFiles(parsed);
  }
}
