import type { CodexPluginThreadConfig } from "./plugin-thread-config.js";
import type { CodexAppServerThreadBinding } from "./session-binding.js";
import type { CodexThreadRequestContext } from "./thread-lifecycle-preflight.js";
import type {
  CodexAppServerThreadLifecycleBinding,
  CodexStartOrResumeThreadParams,
  CodexThreadFinalConfigPatchResult,
  CodexThreadResumePreparation,
} from "./thread-lifecycle-types.js";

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
