/**
 * Final-payload enforcement for sovereign prompts (openclaw#1321, design § 7.1).
 *
 * The renderer chokepoint hands each run the spans its validated render placed. This
 * module checks them in the settled provider request: after `before_provider_request`,
 * provider `wrapStreamFn` edits and every other payload hook, before transport, on every
 * send, including a transport's own retries. It never re-resolves an owner or re-renders.
 */
import { types } from "node:util";
import {
  markModelPayloadObserver,
  modelRequestBodyState,
  serializeModelRequestBody,
} from "@openclaw/ai/internal/model-request-body";
import { isRecord } from "@openclaw/normalization-core/record-coerce";
import { SUMMARIZATION_SYSTEM_PROMPT } from "../../../packages/agent-core/src/harness/compaction/summarization-prompts.js";
import type { SovereignPromptVerification } from "../../config/sessions/session-system-prompt-report.js";
import { createSubsystemLogger } from "../../logging/subsystem.js";
import { isDeeplyFrozenPlainData } from "../../shared/immutable-data.js";
import type { StreamFn } from "../runtime/index.js";
import {
  isCheckedApi,
  isPlainJsonContainer,
  readJsonRecord,
  SYSTEM_PROMPT_CARRIERS,
  type SystemPromptCarrier,
} from "./provider-carriers.js";
import type { SovereignPromptSpans } from "./runtime.js";
import { describeSovereignPromptsRefused, SovereignPromptRefusal } from "./snapshot.js";
import { finalPayloadVerified } from "./verification.js";

const log = createSubsystemLogger("agents/sovereign-prompts");

/**
 * Whether every span of this run's agent appears whole in one system text segment of the
 * payload. Formatting a provider adds around a span (cache blocks, an identity block,
 * a developer role) passes; a missing or unrecognised system field fails like an edit.
 */
function carriesSovereignSpans(params: {
  agentId: string;
  spans: SovereignPromptSpans | undefined;
  carrier: SystemPromptCarrier;
  payload: unknown;
  builtConfig: boolean;
}): boolean {
  const { spans } = params;
  const root = readJsonRecord(params.payload);
  const segments = root ? params.carrier.read(root, params.builtConfig) : undefined;
  return (
    spans?.agentId === params.agentId &&
    segments !== undefined &&
    spans.instances.every((instance) => segments.some((text) => text.includes(instance)))
  );
}

type EncodeModelRequestBody = NonNullable<ReturnType<typeof modelRequestBodyState>["encode"]>;

/**
 * A body that continues a stored response, as its API's carrier declares one, sends only new
 * input; `sent` is a parsed request body, so its members are plain data.
 */
function isContinuationDelta(api: string, sent: unknown): boolean {
  const carrier = isCheckedApi(api) ? SYSTEM_PROMPT_CARRIERS[api] : undefined;
  return (
    carrier?.continuedBy !== undefined &&
    isRecord(sent) &&
    typeof sent[carrier.continuedBy] === "string" &&
    carrier.read(sent, false) === undefined
  );
}

/** The request the sent JSON carries, as the provider parses it. */
function parseSentRequest(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    // Not JSON: nothing the check can read, so it refuses. The parse error quotes the body,
    // so it never reaches the run's error.
    return undefined;
  }
}

/** A request member that could run code when its transport reads or serializes it. */
const NOT_DATA = Symbol("not data");

/**
 * The abort signal the Google SDK builder places in its config. Wrappers inside this check
 * combine the run's signal with the caller's, so it is a platform `AbortSignal` other than the
 * one this call received. The platform keeps its state; it has no string-keyed or accessor
 * member of its own, so a transport reading it runs no payload code.
 */
function isPlatformAbortSignal(value: object): boolean {
  return (
    !types.isProxy(value) &&
    Object.getPrototypeOf(value) === AbortSignal.prototype &&
    Reflect.ownKeys(value).every(
      (key) => typeof key === "symbol" && "value" in Object.getOwnPropertyDescriptor(value, key)!,
    )
  );
}

/**
 * A copy of the settled request that its transport alone holds: the own data members of plain
 * objects and arrays, with symbol keys and enumerability kept for transport bookkeeping, read
 * without running payload code. A transport that serializes the request itself, or hands it
 * to an SDK, reads every member after this check. An accessor, a proxy, a function (a `toJSON`,
 * an SDK `fetch` or callable tool) or a class instance would run payload code there, so the
 * request is `NOT_DATA`; and a hook that kept the request it returned could edit it there. No
 * hook holds the copy. An object inside itself has no JSON form and is `NOT_DATA` too; a member
 * shared elsewhere is copied once. Deeply frozen plain data cannot change and is shared, as is a
 * platform abort signal.
 */
function detachRequest(value: unknown, copies = new Map<object, unknown>()): unknown {
  if (typeof value === "function") {
    return NOT_DATA;
  }
  if (
    !value ||
    typeof value !== "object" ||
    isDeeplyFrozenPlainData(value) ||
    isPlatformAbortSignal(value)
  ) {
    return value;
  }
  if (copies.has(value)) {
    // Still unset while its own members are copied: the object contains itself.
    return copies.get(value) ?? NOT_DATA;
  }
  if (!isPlainJsonContainer(value)) {
    return NOT_DATA;
  }
  const array = Array.isArray(value);
  const copy: object = array ? [] : Object.create(Object.getPrototypeOf(value));
  copies.set(value, undefined);
  for (const key of Reflect.ownKeys(value)) {
    if (array && key === "length") {
      continue;
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
    const member = "value" in descriptor ? detachRequest(descriptor.value, copies) : NOT_DATA;
    if (member === NOT_DATA) {
      return NOT_DATA;
    }
    if (descriptor.enumerable && key !== "__proto__") {
      Reflect.set(copy, key, member);
    } else {
      Object.defineProperty(copy, key, {
        value: member,
        enumerable: descriptor.enumerable,
        writable: true,
        configurable: true,
      });
    }
  }
  if (array) {
    Reflect.set(copy, "length", Reflect.get(value, "length"));
  }
  copies.set(value, copy);
  return copy;
}

/** What the check reads of its run. */
type SovereignRequestCheckRun = {
  sessionAgentId: string;
  /** The applied render's spans; a tool refresh can re-render mid-run. */
  sovereignSpans?: () => SovereignPromptSpans | undefined;
  /** Receives each check's outcome for the prompt report; `undefined` after a refusal. */
  onSovereignVerification?: (verification: SovereignPromptVerification | undefined) => void;
};

// A re-sent call can reuse its options' body state; unwrap an earlier check, never nest.
const checkedEncoders = new WeakMap<EncodeModelRequestBody, EncodeModelRequestBody | undefined>();

/**
 * Checks the settled provider request of an `enforce` run. Install it innermost, around
 * the selected transport, so its payload hook is the one the transport calls: it runs
 * the whole outer hook chain first, then checks what that chain returned, against the
 * API the transport built it for. A transport that encodes through the host is checked
 * again on the bytes of each encoded attempt, which covers resends that skip the hook (a
 * slower service tier, stripped reasoning), and sends exactly the bytes it checked. Any other
 * transport, core or plugin, serializes the request itself or through an SDK: it is handed a
 * detached copy of plain data, checked, so what it serializes is what was read. One that still
 * edits that copy before sending (the Google transports materialize video across the whole
 * request) hands the JSON it sends to `admitModelRequestBody`, and those bytes are checked
 * again. A refusal throws before any byte is sent.
 *
 * Each passed check reports `final-payload-verified` with the API it read; a refusal
 * withdraws it, so the run's prompt report holds the outcome of its latest check.
 *
 * A run whose render placed no span (an off agent, a raw run) keeps its stream as is.
 * Compaction summaries share the run's stream with their own code-owned system prompt,
 * which carries no sovereign span; a request whose prompt starts with it is not checked.
 */
export function wrapStreamFnWithSovereignRequestCheck(
  streamFn: StreamFn,
  run: SovereignRequestCheckRun,
): StreamFn {
  const { sessionAgentId: agentId, sovereignSpans: readSpans, onSovereignVerification } = run;
  if (!readSpans?.()) {
    return streamFn;
  }
  const refuse = (refusal: SovereignPromptRefusal): never => {
    // The transport's error projection redacts `key=value` text; the log keeps the site.
    const { line, fields } = describeSovereignPromptsRefused(agentId, refusal);
    log.warn(line, fields);
    onSovereignVerification?.(undefined);
    throw refusal;
  };
  return (model, context, options) => {
    if (context.systemPrompt?.startsWith(SUMMARIZATION_SYSTEM_PROMPT)) {
      return streamFn(model, context, options);
    }
    if (!isCheckedApi(model.api)) {
      refuse(new SovereignPromptRefusal("route_unconverted", { route: `api:${model.api}` }));
    }
    // A provider transport can build for another API than it was routed by (LM Studio).
    let api = model.api;
    let builtConfig = false;
    const assertPayload = (payload: unknown) => {
      const checkedApi = isCheckedApi(api) ? api : undefined;
      if (
        checkedApi &&
        carriesSovereignSpans({
          agentId,
          spans: readSpans(),
          carrier: SYSTEM_PROMPT_CARRIERS[checkedApi],
          payload,
          builtConfig,
        })
      ) {
        onSovereignVerification?.(finalPayloadVerified(checkedApi));
      } else {
        refuse(new SovereignPromptRefusal("transform_altered", { site: "provider_request" }));
      }
    };
    const originalOnPayload = options?.onPayload;
    const checkedOptions: NonNullable<Parameters<StreamFn>[2]> = {
      ...options,
      onPayload: async (payload, payloadModel) => {
        // Read before the outer chain runs: a hook can edit the built request in place.
        builtConfig = isRecord(payload) && isRecord(payload.config);
        const replacement = await originalOnPayload?.(payload, payloadModel);
        api = payloadModel.api;
        const settled = replacement === undefined ? payload : replacement;
        // A transport that encodes through the host sends the bytes checked at encoding,
        // so its request stays its own: frozen input and continuation state rely on identity.
        if (modelRequestBodyState(checkedOptions).enabled) {
          assertPayload(settled);
          return replacement;
        }
        const detached = detachRequest(settled);
        assertPayload(detached);
        return detached;
      },
    };
    // Mutability follows the caller's hook; this one never edits the payload it is handed.
    markModelPayloadObserver(checkedOptions.onPayload!, originalOnPayload);
    const bodyState = modelRequestBodyState(checkedOptions);
    const current = bodyState.encode;
    const encode = current && checkedEncoders.has(current) ? checkedEncoders.get(current) : current;
    const assertSent = (json: string) => {
      const sent = parseSentRequest(json);
      // A Responses continuation sends only new input after `previous_response_id`; the
      // provider reuses the stored prefix the hook check above already passed.
      if (!isContinuationDelta(api, sent)) {
        assertPayload(sent);
      }
    };
    const checkedEncode: EncodeModelRequestBody = async (payload, finalizePayload) => {
      const encoded = encode
        ? await encode(payload, finalizePayload)
        : serializeModelRequestBody(finalizePayload ? finalizePayload(payload) : payload);
      assertSent(new TextDecoder().decode(encoded.body));
      return encoded;
    };
    checkedEncoders.set(checkedEncode, encode);
    bodyState.encode = checkedEncode;
    bodyState.admit = assertSent;
    return streamFn(model, context, checkedOptions);
  };
}
