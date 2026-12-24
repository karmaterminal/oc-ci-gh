import path from "node:path";
import { resolveStateDir } from "../config/paths.js";
import { inspectPendingHistoricalUpgradePlanHold } from "./state-upgrade-replay.js";

export function assertNoPendingHistoricalUpgradePlanHold(
  env: NodeJS.ProcessEnv = process.env,
): void {
  const historicalHold = inspectPendingHistoricalUpgradePlanHold(
    path.resolve(resolveStateDir(env)),
  );
  if (historicalHold) {
    throw new Error(historicalHold);
  }
}
