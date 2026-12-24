/**
 * Compaction outcomes, model routes and errors the compaction hook tests compare against
 * (compact.hooks.test.ts). Split from that test file (max-lines).
 */
import { createCompactHooksResolvedModel } from "./compact.hooks.metadata.test-support.js";

export const abortedCompaction = { ok: false, compacted: false, reason: "compaction aborted" };
export const compacted = { ok: true, compacted: true };
export const notCompacted = { ok: false, compacted: false };
export const unchangedMaintenance = { changed: false, bytesFreed: 0, rewrittenEntries: 0 };

export function lockedFailure(reason = "model_selection_locked") {
  return { ...notCompacted, failure: { reason } };
}

export function assertActiveWhile(active: () => boolean) {
  return () => {
    if (!active()) {
      throw new Error("queued compaction host authority expired");
    }
  };
}

export function subscriptionModel(provider = "openai", modelId = "fake") {
  return {
    ...createCompactHooksResolvedModel(provider, modelId),
    model: {
      provider: "openai",
      id: "fake",
      api: "openai-chatgpt-responses",
      baseUrl: "https://chatgpt.com/backend-api/codex",
      input: [],
    },
  };
}

export function compactionSummary(summary: string, firstKeptEntryId: string) {
  return { summary, firstKeptEntryId, tokensBefore: 120, details: { ok: true } };
}

export function authPlan<T extends object>(extra: T, modelId = "gpt-5.5") {
  return {
    providerForAuth: "openai",
    modelId,
    authProfileProviderForAuth: "openai",
    harnessAuthProvider: "openai",
    selectedAuthMode: "api-key",
    ...extra,
  } as const;
}

export function defaultsConfig<T>(defaults: T) {
  return { agents: { defaults } };
}

export function providerConfig<T>(provider: string, settings: T) {
  return { models: { providers: { [provider]: settings } } };
}

export function rateLimited() {
  return Object.assign(new Error("primary compaction rate limited"), {
    status: 429,
    code: "rate_limit_exceeded",
  });
}

export function codexArgs(overrides: Record<string, unknown> = {}) {
  return { provider: "openai", model: "gpt-5.5", agentHarnessId: "codex", ...overrides };
}

export function openaiRoute(baseUrl = "https://api.openai.com/v1", modelId = "gpt-5.5") {
  return {
    provider: "openai",
    modelId,
    api: "openai-responses",
    baseUrl,
    authRequirement: "api-key",
    requestTransportOverrides: "none",
  } as const;
}
