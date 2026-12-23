/**
 * Like `buildConfiguredAgentSystemPrompt`, this renderer is a sovereign prompt chokepoint
 * (openclaw#1321): a sovereign agent's identity and policy bodies come from its snapshot,
 * and a refused or unloaded agent throws before anything renders. A snapshot is frozen
 * for the process, so the pinned bytes stay stable until the next Gateway start.
 */
import { isRestartEnabled } from "../config/commands.flags.js";
import type { OpenClawConfig } from "../config/types.openclaw.js";
import { describeSystemAgentConfigConflict } from "../system-agent/setup-config-snapshot.js";
import { buildPromisedWorkPromptSection } from "./promised-work-prompt.js";
import {
  beginSovereignPromptRender,
  resolveSovereignPromptSnapshot,
  type SovereignPromptSpans,
} from "./sovereign-prompts/runtime.js";
import { continuationChoices } from "./system-prompt-continuation.js";
import type { ProviderSystemPromptContribution } from "./system-prompt-contribution.js";
import { buildOpenClawControlSection } from "./system-prompt-control.js";
import { buildDocumentationSection } from "./system-prompt-documentation.js";
import {
  buildCareSection,
  buildExecutionBiasSection,
  buildMediaGenerationToolLines,
  buildProcessInputLine,
  buildRuntimeContextSection,
  buildToolCallStyleSection,
  COMMUNICATION_GUIDANCE,
  normalizeProviderPromptBlock,
} from "./system-prompt-policy-sections.js";
import type { PromptMode } from "./system-prompt.types.js";
import { listToolPromptGuidance } from "./tool-prompt-guidance.js";

const HARNESS_IDENTITY = "You are a personal assistant running inside OpenClaw.";

const collapseBlankLines = (text: string) => text.replace(/\n{3,}/g, "\n\n");

/**
 * Joins the base's lines, collapsing blank-line runs in OpenClaw's own text only. Each line
 * in `spans` is a sovereign body the renderer placed, and keeps its bytes: the handoff
 * check and exact-span redaction look for that body as the loader accepted it (#1001 O7).
 * With no spans this is `lines.join("\n")` collapsed whole, as before.
 */
function joinBaseLines(lines: readonly string[], spans: ReadonlySet<string>): string {
  let joined = "";
  let open = "";
  lines.forEach((line, index) => {
    const separator = index === 0 ? "" : "\n";
    if (spans.has(line)) {
      joined += collapseBlankLines(open + separator) + line;
      open = "";
    } else {
      open += separator + line;
    }
  });
  return joined + collapseBlankLines(open);
}

export function buildAgentHarnessBasePrompt(params: {
  config?: OpenClawConfig;
  /** The agent whose thread this is; selects its sovereign prompt files when it has any. */
  agentId?: string;
  toolNames: Iterable<string>;
  promptMode?: PromptMode;
  promptContribution?: ProviderSystemPromptContribution;
  nativeCommandGuidanceLines?: readonly string[];
  /** The sovereign spans this render placed, for the harness's handoff check. */
  onRenderedSovereignSpans?: (spans: SovereignPromptSpans) => void;
}): string {
  const promptMode = params.promptMode ?? "full";
  const snapshot = resolveSovereignPromptSnapshot({
    config: params.config,
    agentId: params.agentId,
  });
  const sovereign = snapshot ? beginSovereignPromptRender(snapshot) : undefined;
  const placed = (prompt: string) => {
    if (sovereign) {
      params.onRenderedSovereignSpans?.({
        agentId: sovereign.agentId,
        setDigest: sovereign.setDigest,
        instances: sovereign.instances,
      });
    }
    return prompt;
  };
  const identity = sovereign ? sovereign.slot("identity-section.md") : HARNESS_IDENTITY;
  if (promptMode === "none") {
    return placed(identity ?? "");
  }
  const isMinimal = promptMode === "minimal";
  const availableTools = new Set([...params.toolNames].map((name) => name.trim().toLowerCase()));
  const overrides = params.promptContribution?.sectionOverrides;
  const toolGuidance = listToolPromptGuidance(availableTools);
  // A sovereign agent's own execution and tool sections outrank provider overrides.
  const executionBiasOverride = sovereign
    ? undefined
    : normalizeProviderPromptBlock(overrides?.execution_bias);
  const toolCallStyleOverride = sovereign
    ? undefined
    : normalizeProviderPromptBlock(overrides?.tool_call_style);
  const choices = params.config?.agents?.defaults?.continuation?.enabled
    ? continuationChoices(availableTools)
    : [];
  const sections: (readonly (string | undefined | false)[])[] = [
    [identity, ""],
    [!isMinimal && COMMUNICATION_GUIDANCE],
    [normalizeProviderPromptBlock(overrides?.interaction_style)],
    executionBiasOverride
      ? [executionBiasOverride]
      : isMinimal
        ? []
        : buildExecutionBiasSection(sovereign),
    buildPromisedWorkPromptSection(),
    choices.length ? ["## Continuation & Delegation", ...choices, ""] : [],
    [normalizeProviderPromptBlock(params.promptContribution?.stablePrefix)],
    buildRuntimeContextSection(sovereign),
    [""],
    params.nativeCommandGuidanceLines ?? [],
    availableTools.has("process") ? [buildProcessInputLine()] : [],
    availableTools.has("sessions_spawn")
      ? [
          "Follow each spawn's accepted completion mode: collectors need explicit result collection, not completion events.",
          "Treat subagent outputs as reports to synthesize.",
        ]
      : [],
    buildMediaGenerationToolLines(availableTools, sovereign),
    [""],
    toolCallStyleOverride
      ? [toolCallStyleOverride]
      : !isMinimal || availableTools.size > 0
        ? buildToolCallStyleSection(sovereign)
        : [],
    buildCareSection({
      controlToolsAvailable: availableTools.has("openclaw") || availableTools.has("gateway"),
      sovereign,
    }),
    buildOpenClawControlSection({
      setupIssue: params.config ? describeSystemAgentConfigConflict(params.config) : undefined,
      hasOpenClaw: availableTools.has("openclaw"),
      hasGateway: availableTools.has("gateway"),
      hasExec: availableTools.has("exec"),
      restartCommandsEnabled: params.config ? isRestartEnabled(params.config) : true,
    }),
    toolGuidance.flatMap((section) => [section, ""]),
    isMinimal ? [] : buildDocumentationSection({ availableTools, sandboxed: false }),
  ];
  const lines = sections
    .flat()
    .filter((line): line is string => line !== undefined && line !== false);
  // A loaded body is trimmed, so the final trim only reaches OpenClaw's own text.
  return placed(joinBaseLines(lines, new Set(sovereign?.instances)).trim());
}
