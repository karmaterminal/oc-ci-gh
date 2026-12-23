/**
 * `capability tts convert` profile hydration cases (capability-cli.test.ts). Split from that
 * test file (max-lines).
 */
export const ttsProfileHydrationCases = [
  {
    name: "default provider without a config block",
    config: {},
    args: [],
    expected: { tts: { providers: { openai: { apiKey: "profile-openai-key" } } } },
  },
  {
    name: "root provider",
    config: { tts: { providers: { openai: { voice: "coral" } } } },
    args: ["--provider", " OpenAI ", "--model", " openai/gpt-4o-mini-tts ", "--voice", "alloy"],
    expectedOverrides: {
      provider: "openai",
      providerOverrides: { openai: { modelId: "gpt-4o-mini-tts", voiceId: "alloy" } },
    },
    expected: {
      tts: { providers: { openai: { voice: "coral", apiKey: "profile-openai-key" } } },
    },
  },
  {
    name: "channel provider",
    config: {
      channels: { discord: { tts: { providers: { openai: { speakerVoice: "nova" } } } } },
    },
    args: ["--channel", "discord"],
    expected: {
      channels: {
        discord: {
          tts: { providers: { openai: { speakerVoice: "nova", apiKey: "profile-openai-key" } } },
        },
      },
    },
  },
];
