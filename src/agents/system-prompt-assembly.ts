/**
 * Final assembly of the configured agent prompt: nested section lines joined, the stable
 * region's LRU, and the last blinding pass. Split from system-prompt.ts, which renders the
 * sections (max-lines).
 */
import { LruCache } from "../infra/lru-cache.js";
import type { SovereignPromptRender } from "./sovereign-prompts/runtime.js";
import { blindWorkspace } from "./system-prompt-runtime.js";

export type PromptLine = string | false | undefined | PromptLine[];

export function joinPromptLines(lines: readonly PromptLine[]): string {
  return lines
    .map((line) => (Array.isArray(line) ? joinPromptLines(line) : line))
    .filter(Boolean)
    .join("\n");
}

const MAX_STABLE_PROMPT_PREFIX_BYTES = 4 * 1024 * 1024;
const stablePromptPrefixCache = new LruCache<string>(64, {
  maxBytes: MAX_STABLE_PROMPT_PREFIX_BYTES,
  sizeOf: (prefix) => 2 * prefix.length,
});

export function cacheStablePromptPrefix(key: string, build: () => string): string {
  const cached = stablePromptPrefixCache.get(key);
  if (cached !== undefined) {
    return cached;
  }

  const value = build();
  if (2 * value.length <= MAX_STABLE_PROMPT_PREFIX_BYTES) {
    stablePromptPrefixCache.set(key, value);
  }
  return value;
}

/** Blinds workspace paths and re-registers sovereign instances as they then ship. */
export function blindSovereignPrompt(
  prompt: string,
  params: Parameters<typeof blindWorkspace>[1] & { sovereign?: SovereignPromptRender },
): string {
  if (params.runtimeInfo?.blind) {
    params.sovereign?.rewrite((text) => blindWorkspace(text, params));
  }
  return blindWorkspace(prompt, params);
}
