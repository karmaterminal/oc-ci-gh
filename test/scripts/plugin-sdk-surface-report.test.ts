import fs from "node:fs";
import { beforeAll, beforeEach, expect, it } from "vitest";
import {
  privateLocalOnlyPluginSdkEntrypoints,
  publicPluginSdkEntrypoints,
} from "../../scripts/lib/plugin-sdk-entries.mts";
import {
  collectPluginSdkSurfaceReport,
  evaluatePluginSdkSurfaceReport,
  readPluginSdkSurfaceBudgets,
} from "../../scripts/plugin-sdk-surface-report.mts";

type SurfaceReport = Awaited<ReturnType<typeof collectPluginSdkSurfaceReport>>;
let baseReport: SurfaceReport;
let surfaceReport: SurfaceReport;
function failures(budget?: string, value: number | Record<string, number> = 0) {
  const env = budget ? { [`OPENCLAW_PLUGIN_SDK_MAX_${budget}`]: JSON.stringify(value) } : {};
  return evaluatePluginSdkSurfaceReport(surfaceReport, readPluginSdkSurfaceBudgets(env));
}

beforeAll(async () => {
  baseReport = await collectPluginSdkSurfaceReport();
});
beforeEach(() => {
  surfaceReport = structuredClone(baseReport);
});

it("accepts frozen named facades while rejecting missing deprecated reexports", () => {
  expect(surfaceReport.deprecatedBarrelWithoutReexports).toEqual([]);
  surfaceReport.deprecatedBarrelWithoutReexports = ["fixture-facade"];
  expect(failures()).toContain("deprecated barrel entrypoints without reexports: fixture-facade");
});

it("keeps approval store internals out of public approval helpers", () => {
  const source = fs.readFileSync("src/plugin-sdk/exec-approvals-runtime.ts", "utf8");
  expect(source).not.toMatch(/export\s+(?:type\s+)?\*\s+from\s+["'][^"']*exec-approvals/u);

  expect(source).not.toMatch(
    /ensureExecApprovalsSnapshot|persistAllowAlwaysDecisionLocked|recordAllowlistMatchesUseLocked|resolveExecApprovalsLocked|restoreExecApprovalsSnapshotLocked|updateExecApprovals/u,
  );
});

it("rejects callable surface growth from the canonical source graph", () => {
  const callableExports = surfaceReport.publicStats.totals.callableExports;
  expect(failures("PUBLIC_FUNCTION_EXPORTS", callableExports - 1)).toContain(
    `public callable exports ${callableExports} > ${callableExports - 1}`,
  );
});

it("rejects deprecated export growth by public entrypoint", () => {
  const core = surfaceReport.publicStats.byEntrypoint.get("core")!;
  surfaceReport.publicStats.byEntrypoint = new Map([["core", { ...core, deprecatedExports: 3 }]]);
  expect(failures("PUBLIC_DEPRECATED_EXPORTS_BY_ENTRYPOINT", { core: 1 })).toContain(
    "public deprecated exports in core 3 > 1",
  );
});

// #1001 O5 (🌊, 2026-12-01 10:43Z): the sovereign prompt checks reach the bundled Codex harness
// through a private official-plugin entrypoint, never the public SDK. Making it public turns this red.
it("keeps the sovereign prompt carrier entrypoint private", () => {
  const entry = "agent-harness-attempt-runtime";
  const sovereign = [
    "assertSovereignPromptRoute",
    "checkSovereignPromptHandoff",
    "SovereignPromptHandoffReceipt",
    "SovereignPromptSpans",
  ];
  expect(privateLocalOnlyPluginSdkEntrypoints).toContain(entry);
  expect(publicPluginSdkEntrypoints).not.toContain(entry);
  // A runtime-only package export for official plugins: no types, declarations left unpublished.
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8")) as {
    exports: Record<string, unknown>;
    files: string[];
  };
  expect(pkg.exports[`./plugin-sdk/${entry}`]).toEqual({
    default: `./dist/plugin-sdk/${entry}.js`,
  });
  expect(pkg.files).toContain(`!dist/plugin-sdk/${entry}.d.ts`);
  // The checks are exported there, and from no public entrypoint.
  const carrier = surfaceReport.localOnlyStats.byEntrypoint.get(entry)!;
  expect(carrier.exportNames).toEqual(expect.arrayContaining(sovereign));
  for (const [name, stats] of surfaceReport.publicStats.byEntrypoint) {
    expect(
      stats.exportNames.filter((exported) => sovereign.includes(exported)),
      name,
    ).toEqual([]);
  }
  // The public ceilings hold; counting the carrier as public breaks both.
  expect(failures()).toEqual([]);
  const { budgets } = readPluginSdkSurfaceBudgets({});
  surfaceReport.publicStats.totals.exports += carrier.exports;
  surfaceReport.publicStats.totals.callableExports += carrier.callableExports;
  expect(failures()).toEqual(
    expect.arrayContaining([
      `public exports ${surfaceReport.publicStats.totals.exports} > ${budgets.publicExports}`,
      `public callable exports ${surfaceReport.publicStats.totals.callableExports} > ${budgets.publicFunctionExports}`,
    ]),
  );
});
