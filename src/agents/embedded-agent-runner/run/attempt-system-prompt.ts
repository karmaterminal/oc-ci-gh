import { shareSystemPromptPrefix } from "../../sessions/system-prompt-pool.js";
<<<<<<< ours
import type { buildConfiguredAgentSystemPromptParts } from "../../system-prompt-config.js";
||||||| base
import type { buildConfiguredAgentSystemPrompt } from "../../system-prompt-config.js";
=======
import {
  assertSovereignSpansIntact,
  type SovereignPromptSpans,
} from "../../sovereign-prompts/runtime.js";
import type { buildConfiguredAgentSystemPrompt } from "../../system-prompt-config.js";
>>>>>>> theirs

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
<<<<<<< ours
  const rendered = await buildConfiguredAgentSystemPromptParts({
||||||| base
  const baseSystemPrompt = await buildConfiguredAgentSystemPrompt({
=======
  const rendered: { sovereignSpans?: SovereignPromptSpans } = {};
  const baseSystemPrompt = await buildConfiguredAgentSystemPrompt({
>>>>>>> theirs
    ...params.embeddedSystemPrompt,
    onRenderedSkillsPrompt: (skillsPrompt) => {
      renderedSkillsPrompt = skillsPrompt;
      params.embeddedSystemPrompt.onRenderedSkillsPrompt?.(skillsPrompt);
    },
    onRenderedSovereignSpans: (spans) => {
      rendered.sovereignSpans = spans;
    },
  });
<<<<<<< ours
  if (params.isRawModelRun) {
    return {
      systemPrompt: shareSystemPromptPrefix(""),
      skillsPrompt: "",
      turnEnvironment: undefined,
    };
  }
||||||| base
  const transformedSystemPrompt = params.isRawModelRun
    ? ""
    : params.transformSystemPrompt(baseSystemPrompt);
  // Runtime additions at the cache boundary stay outside both owned regions;
  // permission refreshes replace capability guidance without dropping that context.
  const splitPrompt = splitSystemPromptCacheBoundary(transformedSystemPrompt);
  const systemPrompt = shareSystemPromptPrefix(
    params.isRawModelRun
      ? ""
      : splitPrompt
        ? `${renderAttemptPromptSection("STABLE", splitPrompt.stablePrefix)}${SYSTEM_PROMPT_CACHE_BOUNDARY}${renderAttemptPromptSection("DYNAMIC", splitPrompt.dynamicSuffix)}` // nosemgrep: security.opengrep.ghsa-2qj5-gwg2-xwc4.openclaw.prompt-unsanitized-literal-interpolation -- These are complete prompts from trusted builders/transforms; path literals are sanitized at their producers, not by flattening prompt newlines here.
        : renderAttemptPromptSection("STABLE", transformedSystemPrompt),
  );
  // Refresh closures borrow the shared render, not a per-attempt source string.
  const sections = splitSystemPromptCacheBoundary(systemPrompt);
  const stablePrompt = sections?.stablePrefix ?? systemPrompt;
  const dynamicPrompt = sections?.dynamicSuffix ?? "";

=======
  // A raw run sends no system prompt, so no sovereign span reaches its provider request.
  const sovereignSpans = params.isRawModelRun ? undefined : rendered.sovereignSpans;
  const transformedSystemPrompt = params.isRawModelRun
    ? ""
    : params.transformSystemPrompt(baseSystemPrompt);
  if (sovereignSpans) {
    assertSovereignSpansIntact(transformedSystemPrompt, sovereignSpans.instances);
  }
  // Runtime additions at the cache boundary stay outside both owned regions;
  // permission refreshes replace capability guidance without dropping that context.
  const splitPrompt = splitSystemPromptCacheBoundary(transformedSystemPrompt);
  const systemPrompt = shareSystemPromptPrefix(
    params.isRawModelRun
      ? ""
      : splitPrompt
        ? `${renderAttemptPromptSection("STABLE", splitPrompt.stablePrefix)}${SYSTEM_PROMPT_CACHE_BOUNDARY}${renderAttemptPromptSection("DYNAMIC", splitPrompt.dynamicSuffix)}` // nosemgrep: security.opengrep.ghsa-2qj5-gwg2-xwc4.openclaw.prompt-unsanitized-literal-interpolation -- These are complete prompts from trusted builders/transforms; path literals are sanitized at their producers, not by flattening prompt newlines here.
        : renderAttemptPromptSection("STABLE", transformedSystemPrompt),
  );
  // Refresh closures borrow the shared render, not a per-attempt source string.
  const sections = splitSystemPromptCacheBoundary(systemPrompt);
  const stablePrompt = sections?.stablePrefix ?? systemPrompt;
  const dynamicPrompt = sections?.dynamicSuffix ?? "";

>>>>>>> theirs
  return {
<<<<<<< ours
    systemPrompt: shareSystemPromptPrefix(params.transformSystemPrompt(rendered.systemPrompt)),
    skillsPrompt: renderedSkillsPrompt,
    turnEnvironment: rendered.turnEnvironment,
||||||| base
    systemPrompt,
    skillsPrompt: params.isRawModelRun ? "" : renderedSkillsPrompt,
    refreshSystemPrompt: (currentSystemPrompt: string, permissionNotice?: string) => {
      if (params.isRawModelRun) {
        return currentSystemPrompt;
      }
      const nextNotice = permissionNotice
        ? renderAttemptPromptSection("PERMISSION", permissionNotice)
        : undefined;
      let replacedNotice = false;
      // Hooks can return any older generation. Replace owned segments by identity,
      // not their prior text; external additions and whole-prompt overrides survive.
      const refreshed = currentSystemPrompt.replace(
        ATTEMPT_PROMPT_SECTION,
        (_match, section: string) => {
          if (section === "PERMISSION") {
            replacedNotice = true;
            return nextNotice ?? _match;
          }
          return section === "STABLE" ? stablePrompt : dynamicPrompt;
        },
      );
      return shareSystemPromptPrefix(
        replacedNotice || !nextNotice ? refreshed : `${refreshed}\n\n${nextNotice}`,
      );
    },
=======
    systemPrompt,
    skillsPrompt: params.isRawModelRun ? "" : renderedSkillsPrompt,
    sovereignSpans,
    refreshSystemPrompt: (currentSystemPrompt: string, permissionNotice?: string) => {
      if (params.isRawModelRun) {
        return currentSystemPrompt;
      }
      const nextNotice = permissionNotice
        ? renderAttemptPromptSection("PERMISSION", permissionNotice)
        : undefined;
      let replacedNotice = false;
      // Hooks can return any older generation. Replace owned segments by identity,
      // not their prior text; external additions and whole-prompt overrides survive.
      const refreshed = currentSystemPrompt.replace(
        ATTEMPT_PROMPT_SECTION,
        (_match, section: string) => {
          if (section === "PERMISSION") {
            replacedNotice = true;
            return nextNotice ?? _match;
          }
          return section === "STABLE" ? stablePrompt : dynamicPrompt;
        },
      );
      return shareSystemPromptPrefix(
        replacedNotice || !nextNotice ? refreshed : `${refreshed}\n\n${nextNotice}`,
      );
    },
>>>>>>> theirs
  };
}
