import path from "node:path";
import { expect, it, vi } from "vitest";
import { readAttemptTerminal } from "./attempt-terminal.test-helper.js";
import { setCodexTestToolFactory } from "./host-capability.test-support.js";
import type { JsonObject } from "./protocol.js";
import {
  createCodexRuntimePlanFixture,
  createParams,
  createRuntimeDynamicTool,
  createStartedThreadHarness,
  runCodexAppServerAttempt,
  setCodexTestModelSupportsTools,
  setupRunAttemptTestHooks,
  tempDir,
} from "./run-attempt-test-harness.js";

setupRunAttemptTestHooks();

const SCRIPT = "call_6370e24377a24b998b50d87aa74aa8e4";
const WORK = "exec-11111111-2222-4333-8444-555555555555";
const REPLY = "exec-506a4702-cdf8-4652-ab6b-a6c6902024ba";

it("completes the turn when a script's final reply interrupts the script", async () => {
  const harness = createStartedThreadHarness();
  const params = createParams(path.join(tempDir, "script-reply.jsonl"), tempDir);
  setCodexTestModelSupportsTools(params, true);
  params.runtimePlan = createCodexRuntimePlanFixture();
  params.sourceReplyDeliveryMode = "message_tool_only";
  params.messageChannel = "discord";
  params.currentChannelId = "123";
  const openParameters = { type: "object", properties: {}, additionalProperties: true };
  const continueWork = {
    ...createRuntimeDynamicTool("continue_work"),
    parameters: openParameters,
  };
  const message = {
    ...createRuntimeDynamicTool("message"),
    parameters: openParameters,
    execute: vi.fn(async () => ({
      content: [{ type: "text" as const, text: "Sent." }],
      details: {
        ok: true,
        messageDelivery: {
          status: "settled",
          partialDelivery: false,
          createdThreadIds: [],
          sourceReplyDelivered: true,
        },
      },
    })),
  };
  setCodexTestToolFactory(params, () => [continueWork, message]);
  const run = runCodexAppServerAttempt(params);
  try {
    await run.waitForTurnAccepted();
    await harness.notify({
      method: "rawResponseItem/completed",
      params: {
        threadId: "thread-1",
        turnId: "turn-1",
        item: {
          type: "custom_tool_call",
          name: "exec",
          call_id: SCRIPT,
          input: "await tools.continue_work({}); await tools.message({});",
        },
      },
    });
    await harness.notify({
      method: "rawResponse/completed",
      params: { threadId: "thread-1", turnId: "turn-1", responseId: "script-response" },
    });
    const call = (callId: string, tool: string, args: JsonObject) =>
      harness.handleServerRequest({
        id: callId,
        method: "item/tool/call",
        params: {
          threadId: "thread-1",
          turnId: "turn-1",
          callId,
          namespace: null,
          tool,
          arguments: args,
        },
      });
    await expect(call(WORK, "continue_work", { reason: "next step" })).resolves.toMatchObject({
      success: true,
    });
    await expect(
      call(REPLY, "message", { action: "send", message: "Done for now." }),
    ).resolves.toMatchObject({ success: true });
    await harness.waitForMethod("turn/interrupt");
    const result = await run;

    expect(continueWork.execute).toHaveBeenCalledOnce();
    expect(message.execute).toHaveBeenCalledOnce();
    expect(result.didDeliverSourceReplyViaMessageTool).toBe(true);
    expect(readAttemptTerminal(result)).toMatchObject({ aborted: false, promptError: null });
    expect(result.messagesSnapshot.filter(({ role }) => role === "toolResult")).toMatchObject([
      { toolCallId: WORK, isError: false },
      { toolCallId: REPLY, isError: false },
      {
        toolCallId: SCRIPT,
        toolName: "exec",
        isError: false,
        details: { status: "interrupted", reason: "message" },
        __openclaw: { toolOutput: { outcome: "unknown" } },
      },
    ]);
  } finally {
    harness.close();
    await Promise.allSettled([run]);
  }
});
