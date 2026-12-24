// Harness routes (Codex) frame workspace files with their own preamble; a sovereign prompt
// agent's personal USER.md line there is its own fragment, never the built-in one (#1321).
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { OpenClawConfig } from "../../config/types.js";
import { resetSovereignRedactionForTests } from "../../logging/sovereign-redaction.js";
import * as bootstrapRuntime from "../bootstrap-files.js";
import { resetSovereignPromptRuntimeForTests } from "../sovereign-prompts/runtime.js";
import {
  body,
  sovereignAgentsConfig,
  useSovereignTempDirs,
  writeAgentGeneration,
} from "../sovereign-prompts/sovereign-fixture.test-support.js";
import { PERSONAL_USER_CONTEXT_INSTRUCTIONS } from "../system-prompt-context-files.js";
import { prepareAgentWorkspaceContext } from "./workspace-context.js";

const tempDirs = useSovereignTempDirs(afterEach);
afterEach(() => {
  vi.restoreAllMocks();
  resetSovereignPromptRuntimeForTests();
  resetSovereignRedactionForTests();
});

const workspaceDir = path.resolve("workspace-context-sovereign-fixture");
const PERSONAL = "project-context-section.d/personal-user.md";

it("uses the agent's own personal-user line, omits it when absent, and keeps stock when off", async () => {
  vi.spyOn(bootstrapRuntime, "resolveBootstrapFilesForRun").mockResolvedValue([
    {
      name: "USER.md",
      path: path.join(workspaceDir, "users/alice/USER.md"),
      content: "alice.",
      missing: false,
      personalUser: true,
    },
    {
      name: "SOUL.md",
      path: path.join(workspaceDir, "SOUL.md"),
      content: "Agent voice.",
      missing: false,
    },
  ] as Awaited<ReturnType<typeof bootstrapRuntime.resolveBootstrapFilesForRun>>);
  const withFragment = tempDirs.make("openclaw-sovereign-persona-");
  writeAgentGeneration(withFragment, "framed", { files: { [PERSONAL]: body(PERSONAL) } });
  const withoutFragment = tempDirs.make("openclaw-sovereign-persona-");
  writeAgentGeneration(withoutFragment, "bare");
  const config = sovereignAgentsConfig({
    framed: { agentDir: withFragment, mode: "enforce" },
    bare: { agentDir: withoutFragment, mode: "enforce" },
    plain: { agentDir: withoutFragment },
  }) as OpenClawConfig;
  const persona = async (agentId: string) => {
    const context = await prepareAgentWorkspaceContext({
      workspaceDir,
      scope: "full",
      config,
      agentId,
      bootstrapUserProfileId: "alice",
    });
    expect(context.sharedPersonaInstructions).not.toContain(body(PERSONAL).trim());
    expect(context.sharedPersonaInstructions).not.toContain(PERSONAL_USER_CONTEXT_INSTRUCTIONS);
    return [context.personaInstructions ?? "", context.personalPersonaInstructions ?? ""];
  };

  for (const framed of await persona("framed")) {
    expect(framed).toContain(body(PERSONAL).trim());
    expect(framed).not.toContain(PERSONAL_USER_CONTEXT_INSTRUCTIONS);
  }
  for (const bare of await persona("bare")) {
    expect(bare).toContain("alice.");
    expect(bare).not.toContain(PERSONAL_USER_CONTEXT_INSTRUCTIONS);
  }
  for (const plain of await persona("plain")) {
    expect(plain).toContain(PERSONAL_USER_CONTEXT_INSTRUCTIONS);
  }
});
