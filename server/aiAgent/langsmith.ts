import { createHash, randomUUID } from 'node:crypto';
import { isSafeExternalHttpsUrl, type AiAgentConfig } from './config.js';
import { redactSensitiveDataForTelemetry } from './guardrails.js';
import { fetchWithTimeout } from '../monitoring.js';

export interface LangSmithTracer {
  enabled: boolean;
  rootRunId: string;
  traceUrl: string | null;
  startChild: (params: {
    name: string;
    runType: 'llm' | 'tool' | 'chain' | 'retriever';
    inputs: Record<string, any>;
    extra?: Record<string, any>;
  }) => string;
  endChild: (
    runId: string,
    params: {
      outputs?: Record<string, any>;
      error?: string;
      extra?: Record<string, any>;
    }
  ) => void;
  finish: (params: {
    outputs?: Record<string, any>;
    error?: string;
    extra?: Record<string, any>;
  }) => Promise<void>;
}

interface PendingRun {
  id: string;
  name: string;
  run_type: string;
  start_time: string;
  end_time?: string;
  parent_run_id?: string;
  trace_id: string;
  dotted_order: string;
  inputs: Record<string, any>;
  outputs?: Record<string, any>;
  error?: string;
  extra?: Record<string, any>;
  session_name: string;
  tags?: string[];
}

function formatDottedTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  const micros = `${pad(d.getUTCMilliseconds(), 3)}000`;
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}${micros}Z`;
}

interface ProjectCacheEntry {
  orgId: string;
  projectId: string;
  negative?: boolean;
  expiresAt: number;
}

const projectIdsCache = new Map<string, ProjectCacheEntry>();
const MAX_PROJECT_CACHE = 50;

function makeProjectCacheKey(endpoint: string, project: string, apiKey: string): string {
  const keyHash = createHash('sha256').update(apiKey).digest('hex').slice(0, 8);
  return `${endpoint}|${project}|${keyHash}`;
}

function setProjectCache(cacheKey: string, entry: ProjectCacheEntry): void {
  const now = Date.now();
  if (projectIdsCache.size >= MAX_PROJECT_CACHE) {
    for (const [k, v] of projectIdsCache.entries()) {
      if (v.expiresAt <= now) projectIdsCache.delete(k);
    }
    if (projectIdsCache.size >= MAX_PROJECT_CACHE) {
      const oldest = projectIdsCache.keys().next().value;
      if (oldest) projectIdsCache.delete(oldest);
    }
  }
  projectIdsCache.set(cacheKey, entry);
}

async function resolveLangSmithIds(endpoint: string, apiKey: string, project: string): Promise<{ orgId: string; projectId: string } | null> {
  if (!isSafeExternalHttpsUrl(endpoint)) return null;
  const cacheKey = makeProjectCacheKey(endpoint, project, apiKey);
  const cached = projectIdsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    if (cached.negative) return null;
    return { orgId: cached.orgId, projectId: cached.projectId };
  }
  try {
    const res = await fetchWithTimeout(
      `${endpoint}/api/v1/sessions?limit=25`,
      { headers: { 'x-api-key': apiKey }, redirect: 'manual' },
      2500
    );
    if (!res.ok) {
      console.warn(`[LangSmith] sessions lookup HTTP ${res.status}`);
      setProjectCache(cacheKey, { orgId: '', projectId: '', negative: true, expiresAt: Date.now() + 5 * 60_000 });
      return null;
    }
    const sessions: any = await res.json();
    const match = (Array.isArray(sessions) ? sessions : []).find((s: any) => s?.name === project);
    if (match?.tenant_id && match?.id) {
      const val = { orgId: String(match.tenant_id), projectId: String(match.id), expiresAt: Date.now() + 30 * 60_000 };
      setProjectCache(cacheKey, val);
      return { orgId: val.orgId, projectId: val.projectId };
    }
    setProjectCache(cacheKey, { orgId: '', projectId: '', negative: true, expiresAt: Date.now() + 5 * 60_000 });
  } catch (err: any) {
    console.warn('[LangSmith] sessions lookup skipped:', String(err?.message || err).slice(0, 80));
    setProjectCache(cacheKey, { orgId: '', projectId: '', negative: true, expiresAt: Date.now() + 5 * 60_000 });
  }
  return null;
}

export function createLangSmithTracer(
  cfg: AiAgentConfig,
  meta: {
    name: string;
    inputs: Record<string, any>;
    tags?: string[];
    metadata?: Record<string, any>;
  }
): LangSmithTracer {
  const rootRunId = randomUUID();
  const endpoint = String(cfg.langsmith_endpoint || 'https://api.smith.langchain.com').trim().replace(/\/+$/, '');
  const endpointSafe = isSafeExternalHttpsUrl(endpoint);
  if (cfg.langsmith_enabled && cfg.langsmith_api_key && !endpointSafe) {
    console.warn('[LangSmith] blocked unsafe langsmith_endpoint');
  }
  const enabled = Boolean(cfg.langsmith_enabled && cfg.langsmith_api_key && endpointSafe);
  const project = cfg.langsmith_project || 'joe-store-whatsapp-agent';
  const rootStart = Date.now();
  const rootDotted = `${formatDottedTime(rootStart)}${rootRunId}`;
  const runs = new Map<string, PendingRun>();

  const rootRun: PendingRun = {
    id: rootRunId,
    name: meta.name,
    run_type: 'chain',
    start_time: new Date(rootStart).toISOString(),
    trace_id: rootRunId,
    dotted_order: rootDotted,
    inputs: redactSensitiveDataForTelemetry(meta.inputs),
    session_name: project,
    tags: meta.tags || ['joe-store', 'whatsapp'],
    extra: { metadata: redactSensitiveDataForTelemetry(meta.metadata || {}) },
  };
  runs.set(rootRunId, rootRun);

  let isAws = false;
  try {
    isAws = new URL(endpoint).hostname === 'aws.api.smith.langchain.com';
  } catch {
    isAws = false;
  }
  const uiBase = isAws ? 'https://aws.smith.langchain.com' : 'https://smith.langchain.com';
  const cachedIds = enabled ? projectIdsCache.get(makeProjectCacheKey(endpoint, project, cfg.langsmith_api_key)) : undefined;
  let traceUrl: string | null = enabled
    ? (cachedIds && !cachedIds.negative && cachedIds.expiresAt > Date.now()
      ? `${uiBase}/o/${cachedIds.orgId}/projects/p/${cachedIds.projectId}/r/${rootRunId}`
      : `${uiBase}/o/default/projects/p/${encodeURIComponent(project)}/r/${rootRunId}`)
    : null;

  const tracerObj: LangSmithTracer = {
    enabled,
    rootRunId,
    get traceUrl() {
      return traceUrl;
    },
    startChild({ name, runType, inputs, extra }) {
      const id = randomUUID();
      const now = Date.now();
      runs.set(id, {
        id,
        name,
        run_type: runType,
        start_time: new Date(now).toISOString(),
        parent_run_id: rootRunId,
        trace_id: rootRunId,
        dotted_order: `${rootDotted}.${formatDottedTime(now)}${id}`,
        inputs: redactSensitiveDataForTelemetry(inputs),
        extra: extra ? redactSensitiveDataForTelemetry(extra) : {},
        session_name: project,
      });
      return id;
    },
    endChild(runId, { outputs, error, extra }) {
      const r = runs.get(runId);
      if (!r) return;
      r.end_time = new Date().toISOString();
      if (outputs) r.outputs = redactSensitiveDataForTelemetry(outputs);
      if (error) r.error = String(redactSensitiveDataForTelemetry(error));
      if (extra) r.extra = { ...(r.extra || {}), ...redactSensitiveDataForTelemetry(extra) };
    },
    async finish({ outputs, error, extra }) {
      rootRun.end_time = new Date().toISOString();
      if (outputs) rootRun.outputs = redactSensitiveDataForTelemetry(outputs);
      if (error) rootRun.error = String(redactSensitiveDataForTelemetry(error));
      if (extra) {
        rootRun.extra = { ...(rootRun.extra || {}), ...redactSensitiveDataForTelemetry(extra) };
      }

      if (!enabled) return;

      const resolvedIds = await resolveLangSmithIds(endpoint, cfg.langsmith_api_key, project);
      if (resolvedIds) {
        traceUrl = `${uiBase}/o/${resolvedIds.orgId}/projects/p/${resolvedIds.projectId}/r/${rootRunId}`;
      }

      const postBatch = Array.from(runs.values()).map(r => {
        const usage = (r.extra as any)?.usage || (r.extra as any)?.usage_metadata;
        const promptTok = Number(usage?.input_tokens ?? usage?.prompt_tokens ?? 0);
        const completionTok = Number(usage?.output_tokens ?? usage?.completion_tokens ?? 0);
        const totalTok = Number(usage?.total_tokens ?? (promptTok + completionTok));
        const normalizedExtra = { ...(r.extra || {}) };
        if (totalTok > 0) {
          normalizedExtra.usage_metadata = {
            input_tokens: promptTok,
            output_tokens: completionTok,
            total_tokens: totalTok,
          };
        }
        return {
          id: r.id,
          name: r.name,
          run_type: r.run_type,
          start_time: r.start_time,
          end_time: r.end_time || new Date().toISOString(),
          parent_run_id: r.parent_run_id,
          trace_id: r.trace_id,
          dotted_order: r.dotted_order,
          inputs: r.inputs,
          outputs: r.outputs || {},
          ...(r.error ? { error: r.error } : {}),
          ...(totalTok > 0 ? {
            prompt_tokens: promptTok,
            completion_tokens: completionTok,
            total_tokens: totalTok,
          } : {}),
          extra: normalizedExtra,
          session_name: r.session_name,
          ...(r.tags ? { tags: r.tags } : {}),
        };
      });

      try {
        const res = await fetchWithTimeout(
          `${endpoint}/runs/batch`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-api-key': cfg.langsmith_api_key,
            },
            redirect: 'manual',
            body: JSON.stringify({ post: postBatch }),
          },
          2500
        );
        if (!res.ok) {
          console.warn(`[LangSmith] batch flush HTTP ${res.status}`);
        }
      } catch (err: any) {
        console.warn('[LangSmith] batch flush skipped:', String(err?.message || err).slice(0, 80));
      }
    },
  };
  return tracerObj;
}

export async function testLangSmithConnection(cfg: AiAgentConfig): Promise<{ ok: boolean; message: string }> {
  if (!cfg.langsmith_api_key) {
    return { ok: false, message: 'مفتاح LangSmith API غير مضاف بعد.' };
  }
  const endpoint = String(cfg.langsmith_endpoint || 'https://api.smith.langchain.com').trim().replace(/\/+$/, '');
  if (!isSafeExternalHttpsUrl(endpoint)) {
    return { ok: false, message: 'رابط LangSmith غير آمن أو غير صالح.' };
  }
  try {
    const res = await fetchWithTimeout(
      `${endpoint}/api/v1/sessions?limit=1`,
      {
        headers: { 'x-api-key': cfg.langsmith_api_key },
        redirect: 'manual',
      },
      7000
    );
    if (!res.ok) return { ok: false, message: `LangSmith HTTP ${res.status}` };
    return { ok: true, message: 'تم الاتصال بـ LangSmith بنجاح ✅' };
  } catch (err: any) {
    return { ok: false, message: String(err?.message || 'تعذر الاتصال بـ LangSmith').slice(0, 90) };
  }
}
