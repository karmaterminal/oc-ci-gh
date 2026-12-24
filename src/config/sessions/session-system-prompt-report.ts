/**
 * The sovereign span check a run's request passed (openclaw#1321): `final-payload-verified`
 * in the provider request OpenClaw built, or `handoff-verified` at the last handoff OpenClaw
 * controls on a route whose binary builds the provider request itself. Content-free.
 */
export type SovereignPromptVerification = {
  result: "final-payload-verified" | "handoff-verified";
  /** The converted route: `openclaw` (embedded) or `codex`. */
  route: string;
  /** `provider_request`, or `app_server_handoff`. */
  boundary: string;
  /** The API builder read, or the handoff checked (`thread/start`, `live_thread_reuse`, …). */
  site: string;
};

export type SessionSystemPromptReport = {
  source: "run" | "estimate";
  generatedAt: number;
  sessionId?: string;
  sessionKey?: string;
  provider?: string;
  model?: string;
  workspaceDir?: string;
  modelProfile?:
    | { status: "native-deferred" }
    | {
        status: "resolved";
        profileId: string;
        selectionSource: string;
        ancestry: readonly { profileId: string }[];
        origins: Array<{
          field: string;
          profileId: string;
          kind: "base" | "profile";
          inherited: boolean;
        }>;
        diagnostics: readonly { profileId: string; reason: string }[];
        truncated: boolean;
      };
  bootstrapMaxChars?: number;
  bootstrapTotalMaxChars?: number;
  bootstrapTruncation?: {
    warningMode?: "off" | "once" | "always";
    warningShown?: boolean;
    promptWarningSignature?: string;
    warningSignaturesSeen?: string[];
    truncatedFiles?: number;
    nearLimitFiles?: number;
    totalNearLimit?: boolean;
  };
  sandbox?: {
    mode?: string;
    sandboxed?: boolean;
  };
  /**
   * The sovereign prompt generation this prompt rendered from (openclaw#1321). Names,
   * sizes and digests only; `converted: false` files were validated but not rendered.
   */
  sovereign?: {
    agentId: string;
    generation: string;
    setDigest: string;
    bytes: number;
    files: ReadonlyArray<{
      path: string;
      slot: string;
      bytes: number;
      sha256: string;
      converted: boolean;
    }>;
    /** The run's latest check, absent until one passes and after a refusal. */
    verification?: SovereignPromptVerification;
  };
  systemPrompt: {
    chars: number;
    projectContextChars: number;
    nonProjectContextChars: number;
    estimatedChars?: number;
    hash?: string;
  };
  currentTurn?: {
    kind?: "user_request" | "room_event";
    promptChars: number;
    runtimeContextChars: number;
    modelOnlyPromptChars?: number;
  };
  injectedWorkspaceFiles: Array<
    {
      name: string;
      path: string;
      origin?: {
        kind: "agent-workspace" | "execution-project" | "personal" | "other";
        rootPath?: string;
      };
      missing: boolean;
      rawChars: number;
      profileBudget?: { maxChars: number; remainingChars: number };
    } & (
      | {
          injectionStatus?: "verified" | "overridden";
          injectedChars: number;
          truncated: boolean;
        }
      | {
          injectionStatus: "native_unverified";
          injectedChars: null;
          truncated: null;
        }
    )
  >;
  skills: {
    promptChars: number;
    hash?: string;
    entries: Array<{ name: string; blockChars: number }>;
  };
  tools: {
    listChars: number;
    schemaChars: number;
    entries: Array<{
      name: string;
      source?: "openclaw" | "mcp" | "client";
      sourceName?: string;
      serverName?: string;
      summaryChars: number;
      summaryHash?: string;
      schemaChars: number;
      schemaHash?: string;
      propertiesCount?: number | null;
    }>;
    deferred?: {
      schemaChars: number;
      entries: Array<{
        name: string;
        source: "openclaw" | "mcp" | "client";
        sourceName?: string;
        serverName?: string;
        schemaChars: number | null;
      }>;
    };
  };
};

const pathTail = (filePath: string, segments: number) =>
  filePath
    .split(/[\\/]+/u)
    .slice(-segments)
    .join("/");

export function formatInjectedWorkspaceFileLabel(
  file: { name: string; path: string },
  shownFiles: ReadonlyArray<{ name: string; path: string }>,
  options: { compact?: boolean } = {},
): string {
  const others = shownFiles.filter((other) => other.name === file.name && other.path !== file.path);
  if (others.length === 0) {
    return file.name;
  }
  if (!options.compact) {
    return `${file.name} (${file.path})`;
  }
  for (let segments = 2; ; segments += 1) {
    const label = pathTail(file.path, segments);
    if (
      label === pathTail(file.path, segments + 1) ||
      others.every((other) => pathTail(other.path, segments) !== label)
    ) {
      return label;
    }
  }
}
