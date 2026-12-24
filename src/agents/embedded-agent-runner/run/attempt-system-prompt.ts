import { shareSystemPromptPrefix } from "../../sessions/system-prompt-pool.js";
import {
  assertSovereignSpansIntact,
  type SovereignPromptSpans,
} from "../../sovereign-prompts/runtime.js";
import type { buildConfiguredAgentSystemPromptParts } from "../../system-prompt-config.js";

export type SystemPromptRefresh = ((currentSystemPrompt: string) => string) & {
  freshlyRendered?: boolean;
  permissionNotice?: string;
};
type BuildAttemptSystemPromptParams = {
  isRawModelRun: boolean;
  embeddedSystemPrompt: Parameters<typeof buildConfiguredAgentSystemPromptParts>[0];
  transformSystemPrompt: (systemPrompt: string) => string;
};

export async function buildAttemptSystemPrompt(params: BuildAttemptSystemPromptParams) {
  const { buildConfiguredAgentSystemPromptParts } = await import("../../system-prompt-config.js");
  let renderedSkillsPrompt = "";
  const sovereignRender: { sovereignSpans?: SovereignPromptSpans } = {};
  const rendered = await buildConfiguredAgentSystemPromptParts({
    ...params.embeddedSystemPrompt,
    onRenderedSkillsPrompt: (skillsPrompt) => {
      renderedSkillsPrompt = skillsPrompt;
      params.embeddedSystemPrompt.onRenderedSkillsPrompt?.(skillsPrompt);
    },
    onRenderedSovereignSpans: (spans) => {
      sovereignRender.sovereignSpans = spans;
    },
  });
  if (params.isRawModelRun) {
    // A raw run sends no system prompt, so no sovereign span reaches its provider request.
    return {
      systemPrompt: shareSystemPromptPrefix(""),
      skillsPrompt: "",
      sovereignSpans: undefined,
      turnEnvironment: undefined,
    };
  }
  const { sovereignSpans } = sovereignRender;
  const systemPrompt = params.transformSystemPrompt(rendered.systemPrompt);
  if (sovereignSpans) {
    assertSovereignSpansIntact(systemPrompt, sovereignSpans.instances);
  }
  return {
    systemPrompt: shareSystemPromptPrefix(systemPrompt),
    skillsPrompt: renderedSkillsPrompt,
    sovereignSpans,
    turnEnvironment: rendered.turnEnvironment,
  };
}
