/**
 * What prepareEmbeddedAttemptTransport (attempt-stream-settle.ts) reads of its attempt.
 * Split from that module (max-lines).
 */
import type { ContextEngineInfo } from "../../../context-engine/types.js";
import type { ProviderRuntimePluginHandle } from "../../../plugins/provider-hook-runtime.js";
import type { NativeWebSearchToolPolicyParams } from "../../codex-native-web-search-core.js";
import type { SandboxContext } from "../../sandbox/types.js";
import type { AgentSession, SettingsManager } from "../../sessions/index.js";
import type { wrapStreamFnWithSovereignRequestCheck } from "../../sovereign-prompts/provider-request.js";
import type { ProviderPromptState } from "../provider-prompt-state.js";
import type { ProviderThinkLevel } from "../utils.js";
import type { EmbeddedRunAttemptParams } from "./types.js";

// The sovereign check reads the applied render's spans and reports its result.
export type EmbeddedAttemptTransportInput = Parameters<
  typeof wrapStreamFnWithSovereignRequestCheck
>[1] & {
  assertCronRootCurrent?: () => void;
  attempt: EmbeddedRunAttemptParams;
  contextEngineInfo?: ContextEngineInfo;
  session: AgentSession;
  settingsManager: SettingsManager;
  providerThinkingLevel: ProviderThinkLevel | undefined;
  onCurrentTurnImageFailure?: (count: number) => void;
  sessionAgentId: string;
  workspaceDir: string;
  workspaceOnly: boolean;
  agentDir: string;
  abortSignal: AbortSignal;
  getProviderRuntimeHandle: () => ProviderRuntimePluginHandle;
  sandboxSessionKey: string;
  sandbox?: SandboxContext | null;
  codeModeControlsEnabled: boolean;
  preparedRequesterPolicy: NativeWebSearchToolPolicyParams["preparedRequesterPolicy"];
  /** Hidden catalog entries that a direct call hydrates in this run (directory or on-demand). */
  getDeferredToolEntries?: () => readonly { name: string }[] | undefined;
  providerPromptState: {
    state: ProviderPromptState;
    effectiveContextTokenBudget: number;
    recordEvent?: (type: string, data?: Record<string, unknown>) => void;
  };
};
