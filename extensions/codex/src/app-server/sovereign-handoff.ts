/**
 * Sovereign prompt handoff checks on the Codex route (openclaw#1321).
 *
 * Codex builds the provider request in its binary, so OpenClaw checks each app-server
 * handoff that carries a thread's instructions against the spans of the render that built
 * it. The spans travel with the exact request object built from that render; a copied or
 * reshaped request carries none, so for an enforce agent it refuses rather than passing.
 */
import {
  assertSovereignPromptRoute,
  checkSovereignPromptHandoff,
  type SovereignPromptHandoffReceipt,
  type SovereignPromptSpans,
} from "openclaw/plugin-sdk/agent-harness-attempt-runtime";
import { isOwnedCodexAppServerProcess } from "./auth-start-options.js";
import type { CodexAppServerRuntimeOptions } from "./config-contracts.js";

type CodexSovereignAttempt = Pick<
  Parameters<typeof checkSovereignPromptHandoff>[0],
  "config" | "agentId"
>;
type CodexInstructionRequest = {
  baseInstructions?: string | null;
  developerInstructions?: string | null;
};

const requestSpans = new WeakMap<object, SovereignPromptSpans>();

/** Builds a request whose base render reports its spans, and binds them to that request. */
export function withCodexSovereignSpans<T extends object>(
  build: (onRenderedSovereignSpans: (spans: SovereignPromptSpans) => void) => T,
): T {
  let rendered: SovereignPromptSpans | undefined;
  const request = build((spans) => {
    rendered = spans;
  });
  if (rendered) {
    requestSpans.set(request, rendered);
  }
  return request;
}

/**
 * Checks a thread/start or thread/resume request before it is written, or the request a
 * loaded thread would need, for its reuse. `undefined` for an agent with no sovereign text.
 */
export function checkCodexThreadHandoff(
  attempt: CodexSovereignAttempt,
  site: "thread/start" | "thread/resume" | "live_thread_reuse",
  request: CodexInstructionRequest,
): SovereignPromptHandoffReceipt | undefined {
  return checkSovereignPromptHandoff({
    config: attempt.config,
    agentId: attempt.agentId,
    spans: requestSpans.get(request),
    site,
    carriers: [request.baseInstructions, request.developerInstructions],
  });
}

/**
 * Checks the developer policy refresh after a resume. The resumed history keeps its
 * creation-time developer message, so behind an authored Codex base this text is what
 * carries the spans; on an ordinary thread the base the resume handed carries them.
 */
export function checkCodexPolicyRefresh(
  attempt: CodexSovereignAttempt,
  resumeRequest: CodexInstructionRequest,
  text: string,
): void {
  checkSovereignPromptHandoff({
    config: attempt.config,
    agentId: attempt.agentId,
    spans: requestSpans.get(resumeRequest),
    site: "thread/inject_items",
    carriers: [resumeRequest.baseInstructions, text],
  });
}

// The passed handoff that loaded each live thread, per client: a reused thread keeps the
// instructions of the handoff that loaded it. Process-local like live threads (a restart
// resumes cold, which is checked again); bounded above the client's live-thread capacity.
const loadedThreads = new WeakMap<object, Map<string, SovereignPromptHandoffReceipt>>();
const MAX_LOADED_THREADS = 256;

/** Records the checked handoff that loaded `threadId`; one that passed no check clears it. */
export function recordCodexThreadLoad(
  client: object,
  threadId: string,
  receipt: SovereignPromptHandoffReceipt | undefined,
): void {
  const threads = loadedThreads.get(client) ?? new Map<string, SovereignPromptHandoffReceipt>();
  loadedThreads.set(client, threads);
  threads.delete(threadId);
  if (receipt) {
    threads.set(threadId, receipt);
  }
  for (const oldest of threads.keys()) {
    if (threads.size <= MAX_LOADED_THREADS) {
      break;
    }
    threads.delete(oldest);
  }
}

/** Whether a passed handoff for `receipt`'s agent and generation loaded the live thread. */
export function isCodexThreadLoadedBy(
  client: object,
  threadId: string,
  receipt: SovereignPromptHandoffReceipt,
): boolean {
  const loadedBy = loadedThreads.get(client)?.get(threadId);
  return loadedBy?.agentId === receipt.agentId && loadedBy.setDigest === receipt.setDigest;
}

/**
 * Placement admission for every instruction-bearing handoff (loader design § 5.4, phase A):
 * an enforce agent's thread is started, resumed, reused or refreshed only on OpenClaw's
 * managed Codex binary, spawned as its own stdio child. Span checks prove what a handoff
 * carries, not where it goes. A remote connection (including the sandbox route marked
 * remote) refuses as `codex:remote-app-server`; a loopback WebSocket or Unix socket, whose
 * listener may forward anywhere, an `app-server proxy` launch, and a custom command (the
 * `appServer.command` config or the OPENCLAW_CODEX_APP_SERVER_BIN override) refuse as
 * `codex:unowned-app-server`. Spawning a custom command proves OpenClaw owns its pipe, not
 * that the process behind it ends locally: a forwarding wrapper reaches a server other
 * clients share, where a resume could not prove which instructions its loaded thread runs
 * on. Passing this never waives a handoff's span or loaded-thread checks.
 */
export function assertCodexAppServerPlacement(
  attempt: CodexSovereignAttempt,
  appServer: Pick<CodexAppServerRuntimeOptions, "start" | "connectionClass">,
): void {
  const { start } = appServer;
  const managed = start.commandSource === "managed" || start.commandSource === "resolved-managed";
  const route =
    appServer.connectionClass === "remote"
      ? "codex:remote-app-server"
      : managed && isOwnedCodexAppServerProcess(start)
        ? undefined
        : "codex:unowned-app-server";
  if (route) {
    assertSovereignPromptRoute({ config: attempt.config, agentId: attempt.agentId, route });
  }
}

/** Refuses an enforce agent's reuse of a live thread no passed handoff loaded. */
export function refuseUnverifiedCodexThreadReuse(attempt: CodexSovereignAttempt): void {
  checkSovereignPromptHandoff({
    config: attempt.config,
    agentId: attempt.agentId,
    spans: undefined,
    site: "live_thread_reuse",
    carriers: [],
  });
}

/**
 * Reuse that renders nothing (a native ephemeral thread is sent nothing) takes the loading
 * handoff's receipt when it names this attempt's agent, and otherwise refuses for an enforce
 * agent. `undefined` for an agent with no sovereign text.
 */
export function checkCodexUnrenderedThreadReuse(
  attempt: CodexSovereignAttempt,
  client: object,
  threadId: string,
): SovereignPromptHandoffReceipt | undefined {
  const loadedBy = loadedThreads.get(client)?.get(threadId);
  if (loadedBy?.verification && loadedBy.agentId === attempt.agentId) {
    return { ...loadedBy, verification: { ...loadedBy.verification, site: "live_thread_reuse" } };
  }
  refuseUnverifiedCodexThreadReuse(attempt);
  return undefined;
}
