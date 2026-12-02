<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  XCircle,
} from 'lucide-vue-next';
import { api, type SyncJob, type SyncJobItemStatus, type SyncJobSummary } from '../lib/api';

const route = useRoute();
const router = useRouter();

const jobs = ref<SyncJobSummary[]>([]);
const selected = ref<SyncJob | null>(null);
const loading = ref(true);
const error = ref('');
const logRef = ref<HTMLElement | null>(null);
let timer: ReturnType<typeof setInterval> | null = null;
let polling = false;

const jobId = computed(() => (typeof route.query.job === 'string' ? route.query.job : ''));
const running = computed(
  () => Boolean(selected.value && ['queued', 'running'].includes(selected.value.status)),
);
const progressPercent = computed(() => {
  const job = selected.value;
  if (!job || job.total === 0) return 0;
  return Math.min(100, Math.round((job.completed / job.total) * 100));
});

const jobStatusLabels: Record<string, string> = {
  queued: '排队中',
  running: '同步中',
  succeeded: '已完成',
  partial: '部分失败',
  failed: '失败',
};

const itemStatusLabels: Record<SyncJobItemStatus, string> = {
  pending: '等待中',
  running: '下载中',
  succeeded: '完成',
  failed: '失败',
};

function jobStatusClass(status: string) {
  if (status === 'succeeded') return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200';
  if (status === 'partial') return 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-200';
  if (status === 'failed') return 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-200';
  if (status === 'running') return 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-200';
  return 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
}

function itemStatusClass(status: SyncJobItemStatus) {
  if (status === 'succeeded') return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200';
  if (status === 'failed') return 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-200';
  if (status === 'running') return 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-200';
  return 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';
}

function formatTime(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}

function formatLogTime(value: string) {
  return new Date(value).toLocaleTimeString('zh-CN', { hour12: false });
}

async function scrollLogs() {
  await nextTick();
  if (logRef.value) logRef.value.scrollTop = logRef.value.scrollHeight;
}

async function loadJobs() {
  try {
    jobs.value = await api.get<SyncJobSummary[]>('/app-store/sync-jobs');
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载同步记录失败';
  }
}

async function loadJob(id: string) {
  if (selected.value?.id !== id) selected.value = null;
  loading.value = true;
  error.value = '';
  try {
    selected.value = await api.get<SyncJob>(`/app-store/sync-jobs/${id}`);
    await scrollLogs();
  } catch (e) {
    selected.value = null;
    error.value = e instanceof Error ? e.message : '加载同步任务失败';
  } finally {
    loading.value = false;
  }
}

async function refresh() {
  await loadJobs();
  if (jobId.value) await loadJob(jobId.value);
}

async function poll() {
  if (polling || !running.value || !jobId.value) return;
  polling = true;
  try {
    selected.value = await api.get<SyncJob>(`/app-store/sync-jobs/${jobId.value}`);
    await loadJobs();
    await scrollLogs();
  } catch {
    // 轮询失败时保留当前状态，下次继续重试。
  } finally {
    polling = false;
  }
}

function selectJob(id: string) {
  void router.push({ path: '/sync', query: { job: id } });
}

watch(
  () => route.query.job,
  (id) => {
    if (typeof id === 'string' && id) void loadJob(id);
  },
  { immediate: true },
);

onMounted(async () => {
  await loadJobs();
  if (!jobId.value) {
    if (jobs.value[0]) {
      await router.replace({ path: '/sync', query: { job: jobs.value[0].id } });
    } else {
      loading.value = false;
    }
  }
  timer = setInterval(poll, 1200);
});

onUnmounted(() => {
  if (timer) clearInterval(timer);
  timer = null;
});
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 class="text-lg font-semibold">脚本同步</h2>
        <p class="text-sm text-slate-500">
          查看应用源批量下载脚本的进度、每个应用的结果和实时日志；页面可随时刷新，任务在服务端继续执行。
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button class="btn-ghost !px-3 !py-1.5" @click="router.push('/store')">
          <ArrowLeft class="h-4 w-4" /> 返回应用商店
        </button>
        <button class="btn-ghost !px-3 !py-1.5" :disabled="loading" @click="refresh">
          <RefreshCw class="h-4 w-4" :class="{ 'animate-spin': loading || running }" /> 刷新
        </button>
      </div>
    </div>

    <p v-if="error" class="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-200">
      {{ error }}
    </p>

    <div v-if="!selected && !loading && jobs.length === 0" class="card py-12 text-center">
      <Clock class="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
      <h3 class="mt-3 text-sm font-semibold">还没有同步任务</h3>
      <p class="mt-1 text-xs text-slate-500">在应用商店同步应用源并勾选应用后，下载进度会显示在这里。</p>
      <button class="btn-primary mt-4 !px-3 !py-1.5" @click="router.push('/store')">去应用商店</button>
    </div>

    <div v-else class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div class="space-y-4">
        <div v-if="loading && !selected" class="card py-10 text-center text-sm text-slate-500">加载中…</div>

        <template v-else-if="selected">
          <div class="card space-y-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <h3 class="text-base font-semibold">{{ selected.sourceName }}</h3>
                  <span class="chip" :class="jobStatusClass(selected.status)">
                    {{ jobStatusLabels[selected.status] ?? selected.status }}
                  </span>
                  <span v-if="running" class="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-300">
                    <Loader2 class="h-3.5 w-3.5 animate-spin" /> 正在同步
                  </span>
                </div>
                <p class="mt-1 text-xs text-slate-500">
                  开始 {{ formatTime(selected.startedAt) }}
                  <span v-if="selected.finishedAt"> · 结束 {{ formatTime(selected.finishedAt) }}</span>
                </p>
                <p v-if="selected.currentName" class="mt-1 truncate text-xs text-slate-600 dark:text-slate-300">
                  当前：{{ selected.currentName }} <span class="font-mono text-slate-400">({{ selected.currentKey }})</span>
                </p>
              </div>
              <div class="text-right">
                <div class="text-2xl font-semibold">{{ selected.completed }}<span class="text-sm text-slate-400"> / {{ selected.total }}</span></div>
                <div class="text-xs text-slate-500">成功 {{ selected.succeeded }} · 失败 {{ selected.failed }}</div>
              </div>
            </div>

            <div>
              <div class="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  class="h-full rounded-full bg-brand-600 transition-all duration-500"
                  :style="{ width: `${progressPercent}%` }"
                />
              </div>
              <div class="mt-1 flex justify-between text-[11px] text-slate-500">
                <span>进度 {{ progressPercent }}%</span>
                <span>{{ selected.completed }} / {{ selected.total }}</span>
              </div>
            </div>
          </div>

          <div class="card space-y-3">
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-sm font-semibold">应用下载结果</h3>
              <span class="text-xs text-slate-500">{{ selected.items.length }} 个应用</span>
            </div>
            <div class="space-y-2">
              <div
                v-for="item in selected.items"
                :key="item.key"
                class="rounded-xl border border-slate-200 p-3 dark:border-slate-800"
              >
                <div class="flex items-start gap-3">
                  <div class="mt-0.5">
                    <Loader2 v-if="item.status === 'running'" class="h-4 w-4 animate-spin text-blue-500" />
                    <CheckCircle2 v-else-if="item.status === 'succeeded'" class="h-4 w-4 text-emerald-500" />
                    <XCircle v-else-if="item.status === 'failed'" class="h-4 w-4 text-red-500" />
                    <Clock v-else class="h-4 w-4 text-slate-400" />
                  </div>
                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="text-sm font-medium">{{ item.name }}</span>
                      <span class="chip bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {{ item.action === 'new' ? '新增' : '更新' }}
                      </span>
                      <span class="chip" :class="itemStatusClass(item.status)">
                        {{ itemStatusLabels[item.status] }}
                      </span>
                    </div>
                    <div class="mt-1 text-[11px] text-slate-400">{{ item.key }}</div>
                    <p v-if="item.status === 'succeeded'" class="mt-1 text-xs text-slate-500">
                      已写入 {{ item.scripts ?? 0 }} 个脚本、{{ item.files ?? 0 }} 个文件
                    </p>
                    <p v-if="item.message" class="mt-1 break-words text-xs text-red-600 dark:text-red-300">
                      {{ item.message }}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="card space-y-2">
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-sm font-semibold">下载日志</h3>
              <span class="text-xs text-slate-500">{{ selected.logs.length }} 条</span>
            </div>
            <div
              ref="logRef"
              class="max-h-80 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-xs leading-6 text-slate-200"
            >
              <div v-if="selected.logs.length === 0" class="text-slate-500">等待日志…</div>
              <div
                v-for="(log, index) in selected.logs"
                :key="`${log.at}-${index}`"
                :class="
                  log.level === 'error'
                    ? 'text-red-300'
                    : log.level === 'success'
                      ? 'text-emerald-300'
                      : 'text-slate-300'
                "
              >
                <span class="text-slate-500">[{{ formatLogTime(log.at) }}]</span>
                {{ log.message }}
              </div>
            </div>
          </div>
        </template>
      </div>

      <aside class="card h-fit space-y-2">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-sm font-semibold">最近任务</h3>
          <span class="text-xs text-slate-500">{{ jobs.length }}</span>
        </div>
        <p v-if="jobs.length === 0" class="py-4 text-center text-xs text-slate-500">暂无记录</p>
        <button
          v-for="job in jobs"
          :key="job.id"
          type="button"
          class="w-full rounded-xl border p-2 text-left transition"
          :class="
            job.id === jobId
              ? 'border-brand-300 bg-brand-50/60 dark:border-brand-800 dark:bg-brand-900/20'
              : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60'
          "
          @click="selectJob(job.id)"
        >
          <div class="flex items-center justify-between gap-2">
            <span class="truncate text-xs font-medium">{{ job.sourceName }}</span>
            <span class="chip shrink-0" :class="jobStatusClass(job.status)">
              {{ jobStatusLabels[job.status] ?? job.status }}
            </span>
          </div>
          <div class="mt-1 flex items-center justify-between text-[11px] text-slate-500">
            <span>{{ job.completed }} / {{ job.total }}</span>
            <span>{{ formatTime(job.startedAt) }}</span>
          </div>
        </button>
      </aside>
    </div>
  </div>
</template>
