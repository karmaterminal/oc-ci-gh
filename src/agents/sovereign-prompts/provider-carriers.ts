/**
 * Where each API builder the provider request check reads carries the system prompt
 * (openclaw#1321, design § 7.1): per-API data, apart from the check itself, so the check
 * reads a declared carrier and branches on no provider, model or API name (#1001 O4).
 */
import { types } from "node:util";
import { isRecord } from "@openclaw/normalization-core/record-coerce";
import type { SovereignProviderRequestApi } from "./verification.js";

/**
 * Reads a payload's system text. `builtConfig` says whether the request the transport built,
 * read before any hook ran, nests its settings in `config`: where two transports share an
 * API id, that shape names the carrier.
 */
type SystemTextExtractor = (
  payload: Record<string, unknown>,
  builtConfig: boolean,
) => string[] | undefined;

/*
 * The readers below take only own enumerable data members of plain objects and arrays, what
 * `JSON.stringify` writes, so reading never runs payload code: a proxy, a `toJSON`, a class
 * prototype or an accessor on the way to the system text reads as absent and refuses. That
 * makes the read itself safe, not what is sent: the transport reads and serializes the whole
 * request afterwards, so the check also owns what it sends (see `detachRequest`).
 */
export function isPlainJsonContainer(value: object): boolean {
  if (types.isProxy(value) || Object.hasOwn(value, "toJSON")) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return Array.isArray(value)
    ? prototype === Array.prototype
    : prototype === Object.prototype || prototype === null;
}

export function readJsonRecord(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) && isPlainJsonContainer(value) ? value : undefined;
}

/** The member `JSON.stringify` writes under `key`; an accessor is never called. */
function readJsonMember(container: object, key: string | number): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(container, key);
  return descriptor?.enumerable && "value" in descriptor ? descriptor.value : undefined;
}

function* readJsonElements(array: readonly unknown[]): Iterable<unknown> {
  for (let index = 0; index < array.length; index++) {
    yield readJsonMember(array, index);
  }
}

function readJsonArray(value: unknown): Iterable<unknown> | undefined {
  return Array.isArray(value) && isPlainJsonContainer(value) ? readJsonElements(value) : undefined;
}

/** The text of each element that `read` returns a string for (other elements are skipped). */
function readTexts(
  elements: Iterable<unknown>,
  read: (element: Record<string, unknown>) => unknown,
): string[] {
  const texts: string[] = [];
  for (const element of elements) {
    const record = readJsonRecord(element);
    const text = record ? read(record) : undefined;
    if (typeof text === "string") {
      texts.push(text);
    }
  }
  return texts;
}

/** A string, or an array whose `textType` blocks carry the text (other blocks are skipped). */
function readTextBlocks(value: unknown, textType: string): string[] | undefined {
  if (typeof value === "string") {
    return [value];
  }
  const blocks = readJsonArray(value);
  return blocks
    ? readTexts(blocks, (block) =>
        readJsonMember(block, "type") === textType ? readJsonMember(block, "text") : undefined,
      )
    : undefined;
}

/** The leading system-role messages of a message list: the system prompt position. */
function readLeadingSystemMessages(
  messages: unknown,
  roles: ReadonlySet<string>,
  textType: string,
): string[] | undefined {
  const elements = readJsonArray(messages);
  if (!elements) {
    return undefined;
  }
  const segments: string[] = [];
  for (const element of elements) {
    const message = readJsonRecord(element);
    const role = message ? readJsonMember(message, "role") : undefined;
    if (!message || typeof role !== "string" || !roles.has(role)) {
      break;
    }
    const text = readTextBlocks(readJsonMember(message, "content"), textType);
    if (!text) {
      return undefined;
    }
    segments.push(...text);
  }
  return segments.length > 0 ? segments : undefined;
}

const SYSTEM_ROLES: ReadonlySet<string> = new Set(["system"]);
const SYSTEM_OR_DEVELOPER_ROLES: ReadonlySet<string> = new Set(["system", "developer"]);

/** Responses routes carry the prompt in `instructions`, or first in `input` where unsupported. */
const readResponsesSystemText: SystemTextExtractor = (payload) => {
  const value = readJsonMember(payload, "instructions");
  const instructions = typeof value === "string" ? [value] : undefined;
  const input = readLeadingSystemMessages(
    readJsonMember(payload, "input"),
    SYSTEM_OR_DEVELOPER_ROLES,
    "input_text",
  );
  return instructions || input ? [...(instructions ?? []), ...(input ?? [])] : undefined;
};

/** Gemini `systemInstruction`: a string, or content whose text parts carry the prompt. */
function readGoogleInstruction(value: unknown): string[] | undefined {
  if (typeof value === "string") {
    return [value];
  }
  const content = readJsonRecord(value);
  const parts = readJsonArray(content ? readJsonMember(content, "parts") : value);
  return parts ? readTexts(parts, (part) => readJsonMember(part, "text")) : undefined;
}

/**
 * Whether a Google SDK `config.httpOptions` lets the SDK replace the instruction it converted.
 * The SDK deep-merges `extraBody` into the serialized REST body after converting `config`
 * (`@google/genai` `includeExtraBodyToRequestInit`), so an extra body naming the instruction
 * field, by either of its JSON names, overrides the carrier this check read. Options it cannot
 * read refuse too.
 */
function overridesGoogleInstruction(httpOptions: unknown): boolean {
  if (httpOptions === undefined || httpOptions === null) {
    return false;
  }
  const options = readJsonRecord(httpOptions);
  const extraBody = options ? readJsonMember(options, "extraBody") : undefined;
  if (options && (extraBody === undefined || extraBody === null)) {
    return false;
  }
  const body = readJsonRecord(extraBody);
  return (
    !body ||
    Object.keys(body).some((key) => key === "systemInstruction" || key === "system_instruction")
  );
}

/**
 * Two transports build Gemini requests under these API ids. The SDK builder hands the SDK
 * `GenerateContentParameters`, which sends the instruction from `config` and ignores a
 * top-level field; the managed transport (extensions/google) sends the REST body, which
 * carries it top-level and has no `config`. The built request names the contract, and only
 * that carrier is read: a hook cannot satisfy the check with a field the transport drops.
 */
const readGoogleSystemText: SystemTextExtractor = (payload, builtConfig) => {
  if (!builtConfig) {
    return readGoogleInstruction(readJsonMember(payload, "systemInstruction"));
  }
  const config = readJsonRecord(readJsonMember(payload, "config"));
  return config && !overridesGoogleInstruction(readJsonMember(config, "httpOptions"))
    ? readGoogleInstruction(readJsonMember(config, "systemInstruction"))
    : undefined;
};

/**
 * Where one wire format carries the system prompt, declared as data: the request check reads
 * these fields and branches on no API name (#1001 O4).
 */
export type SystemPromptCarrier = {
  readonly read: SystemTextExtractor;
  /**
   * A string member that makes a body a continuation of a stored response, which carries
   * only new input: the provider reuses the stored prefix, whose system text was checked when
   * it was sent. Absent for a format with no such continuation.
   */
  readonly continuedBy?: string;
};

/** Responses: `instructions`, or the leading system or developer input items. */
const RESPONSES_CARRIER: SystemPromptCarrier = {
  read: readResponsesSystemText,
  continuedBy: "previous_response_id",
};
const GOOGLE_CARRIER: SystemPromptCarrier = { read: readGoogleSystemText };

/**
 * Where each supported API builder (`@openclaw/ai` built-in registrations) places the
 * system prompt; the declared list (verification.ts) and this map must match. An API
 * absent here cannot be checked, so an `enforce` run there refuses.
 */
export const SYSTEM_PROMPT_CARRIERS: Readonly<
  Record<SovereignProviderRequestApi, SystemPromptCarrier>
> = {
  "anthropic-messages": {
    read: (payload) => readTextBlocks(readJsonMember(payload, "system"), "text"),
  },
  "openai-completions": {
    read: (payload) =>
      readLeadingSystemMessages(
        readJsonMember(payload, "messages"),
        SYSTEM_OR_DEVELOPER_ROLES,
        "text",
      ),
  },
  "mistral-conversations": {
    read: (payload) =>
      readLeadingSystemMessages(readJsonMember(payload, "messages"), SYSTEM_ROLES, "text"),
  },
  "openai-responses": RESPONSES_CARRIER,
  "azure-openai-responses": RESPONSES_CARRIER,
  "openai-chatgpt-responses": RESPONSES_CARRIER,
  "google-generative-ai": GOOGLE_CARRIER,
  "google-vertex": GOOGLE_CARRIER,
  "google-interactions": {
    read: (payload) => {
      const value = readJsonMember(payload, "system_instruction");
      return typeof value === "string" ? [value] : undefined;
    },
  },
};

export function isCheckedApi(api: string): api is SovereignProviderRequestApi {
  return Object.hasOwn(SYSTEM_PROMPT_CARRIERS, api);
}
