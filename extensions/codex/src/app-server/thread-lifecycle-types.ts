import type { SovereignPromptHandoffReceipt } from "openclaw/plugin-sdk/agent-harness-attempt-runtime";
import type { AgentHarnessSessionRuntimeParamsV1 } from "openclaw/plugin-sdk/codex-mcp-projection";
import type {
  CodexAppServerLiveThreadOwnership,
  CodexEphemeralThreadPolicy,
} from "./client-thread-owner.js";
import type { CodexAppServerClient } from "./client.js";
import type { CodexInferenceProxy } from "./inference-proxy.js";
import type { CodexInferenceProviderRoutes } from "./inference-routing.js";
import type { CodexNativeModelInputTools } from "./native-model-input-tools.js";
import type { CodexPluginThreadConfig } from "./plugin-thread-config.js";
import type { CodexConfigReadResponse } from "./protocol-control-plane.js";
import type { CodexDynamicToolSpec, CodexServiceTier, JsonObject, JsonValue } from "./protocol.js";
import type {
  CodexBindingAuthority,
  CodexAppServerBindingStore,
  CodexAppServerThreadBinding,
} from "./session-binding.js";
import type { CodexThreadConfigurationOptions } from "./thread-configuration-options.js";
import type { CodexContextEngineThreadBootstrapProjection } from "./thread-context-engine.js";
import type { CodexThreadRequestContext } from "./thread-lifecycle-preflight.js";
import type { CodexThreadLifecycleTimingTracker } from "./thread-lifecycle-timing.js";

type CodexAppServerThreadLifecycle = {
  action: "started" | "resumed" | "forked";
  preserveExistingBinding?: true;
  rotatedContextEngineBinding?: boolean;
  activeTurnIds?: string[];
  resumeInstructionSources?: readonly string[];
};

export type CodexAppServerThreadLifecycleBinding = CodexAppServerThreadBinding & {
  lifecycle: CodexAppServerThreadLifecycle;
  liveThreadConfigFingerprint?: string;
  liveThreadEphemeralPolicy?: CodexEphemeralThreadPolicy;
  liveThreadOwnership?: CodexAppServerLiveThreadOwnership;
  clearInheritedServiceTier?: true;
  preparedServiceTier?: CodexServiceTier | null;
  preparedOpenClawBaseInstructions?: string;
  preparedInstructionSources?: CodexEphemeralThreadPolicy["instructionSources"];
  preparedEffectiveConfig?: CodexConfigReadResponse;
  preparedToolResultMaxBytes?: number;
  // Native auth may omit the persisted provider. Keep the admitted response identity
  // transient so diagnostics neither lose it nor infer it from the requested model.
  admittedModelIdentity?: Pick<CodexAppServerThreadBinding, "model" | "modelProvider">;
  /** The sovereign handoff check this lifecycle passed, for the prompt report; never persisted. */
  sovereignReceipt?: SovereignPromptHandoffReceipt;
};

export type CodexThreadFinalConfigPatchDecision = (
  | { action: "resume"; binding: CodexAppServerThreadBinding }
  | { action: "start" }
) & { nativeModelInputTools?: CodexNativeModelInputTools };

export type CodexThreadFinalConfigPatchResult = {
  configPatch?: JsonObject;
  nativeHookRelayGeneration?: string;
};

export type CodexPluginThreadConfigProvider = {
  enabled: boolean;
  requiresCurrentPolicyCheck?: boolean;
  inputFingerprint?: string;
  enabledPluginConfigKeys?: readonly string[];
  recoverablePluginConfigKeys?: readonly string[];
  accountAppRecoveryEnabled?: boolean;
  build: (options?: { threadId?: string }) => Promise<CodexPluginThreadConfig>;
};

export type CodexStartOrResumeThreadParams = Omit<
  CodexThreadConfigurationOptions,
  "model" | "modelProvider" | "restrictedToolSurfaceInheritedMcpServerNames"
> & {
  inferenceRoute?: CodexInferenceProxy;
  inferenceProviderRoutes?: CodexInferenceProviderRoutes;
  client: CodexAppServerClient;
  abandonClient?: () => Promise<void>;
  reserveResumeThread?: (threadId: string) => { release: () => void };
  bindingStore: CodexAppServerBindingStore;
  params: AgentHarnessSessionRuntimeParamsV1;
  ephemeral?: true;
  authority?: CodexBindingAuthority;
  assertCurrent?: () => void;
  assertCurrentAsync?: () => Promise<void>;
  runtimeModelId?: string;
  agentId?: string;
  agentDir?: string;
  cwd: string;
  dynamicTools: CodexDynamicToolSpec[];
  persistentWebSearchAllowed?: boolean;
  agentWorkspaceDeveloperInstructions?: string;
  turnRefreshableInstructions?: string;
  buildFinalConfigPatch?: (
    decision: CodexThreadFinalConfigPatchDecision,
    client: CodexAppServerClient,
  ) => CodexThreadFinalConfigPatchResult | Promise<CodexThreadFinalConfigPatchResult>;
  nativeHookRelayRequired?: boolean;
  nativeModelAdmission?: "required" | "optional" | "disabled";
  userMcpServersEnabled?: boolean;
  mcpServersFingerprint?: string;
  mcpServersFingerprintEvaluated?: boolean;
  configuredMcpOwnershipVersion?: 1;
  appServerRuntimeFingerprint?: string;
  pluginThreadConfig?: CodexPluginThreadConfigProvider;
  contextEngineProjection?: CodexContextEngineThreadBootstrapProjection;
  historyBootstrapItems?: JsonValue[] | ((assertCurrent: () => void) => Promise<JsonValue[]>);
  historyDeltaItems?: JsonValue[];
  signal?: AbortSignal;
  onPrewriteHandoffWait?: (waiting: boolean) => void;
  onPrewriteHandoffCancelled?: () => void;
};

export type CodexThreadResumePreparation = {
  model?: string | null;
  modelProvider?: string | null;
  assertConfigured: () => void;
  assertCurrent: () => void;
  dispose: () => void;
  settledSystemError: boolean;
  releaseFailedRemoteRuntime: (releasedOnCurrentClient: boolean) => Promise<void>;
  waitForUnload: (requireClosed?: boolean) => Promise<boolean>;
};

export type CodexResumeThreadContext = CodexThreadRequestContext & {
  binding: CodexAppServerThreadBinding;
  requireRestrictedThreadConfigFingerprint?: boolean;
  stageBindingReplacement: (operation: string) => void;
  prebuiltPluginThreadConfig?: CodexPluginThreadConfig;
  buildLoadedPluginThreadConfig?: (
    binding: CodexAppServerThreadBinding,
  ) => Promise<CodexPluginThreadConfig | undefined>;
  prebuiltFinalConfigPatch?: CodexThreadFinalConfigPatchResult;
  prepareResume: () => Promise<CodexThreadResumePreparation>;
  releaseRetainedThread: (assertCurrent: () => void) => Promise<boolean>;
};

export type CodexStartThreadContext = CodexThreadRequestContext & {
  prebuiltPluginThreadConfig?: CodexPluginThreadConfig;
  preserveExistingBinding: boolean;
  rotatedContextEngineBinding: boolean;
  replacementPredecessor?: CodexAppServerThreadBinding;
};

export type CodexWarmThreadReuseParams = CodexThreadRequestContext & {
  params: CodexStartOrResumeThreadParams;
  binding: CodexAppServerThreadBinding;
  clientId?: string;
  requireRestrictedThreadConfigFingerprint?: boolean;
  buildLoadedPluginThreadConfig: (
    binding: CodexAppServerThreadBinding,
  ) => Promise<CodexPluginThreadConfig | undefined>;
};

export type CodexWarmThreadReuseResult =
  | {
      kind: "ready";
      binding: CodexAppServerThreadLifecycleBinding;
      cleanupOnFailure?: () => Promise<void>;
    }
  | { kind: "rotate" }
  | { kind: "resume"; prebuiltFinalConfigPatch?: CodexThreadFinalConfigPatchResult };

export type CodexLiveThreadReleaseParams = {
  client: CodexAppServerClient;
  abandonClient?: () => Promise<void>;
  lifecycleTiming: CodexThreadLifecycleTimingTracker;
  threadId: string;
  assertCurrent?: () => void;
  withCurrent?: (write: () => void) => Promise<void>;
  signal?: AbortSignal;
};
