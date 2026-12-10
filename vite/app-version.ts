import { execFileSync } from "node:child_process";

export function parseBuildNumber(value: string): number {
  if (!/^\d+$/.test(value)) {
    throw new Error(`Build number must be a non-negative integer: ${value}`);
  }

  const buildNumber = Number(value);
  if (!Number.isSafeInteger(buildNumber)) {
    throw new Error(`Build number must be a safe integer: ${value}`);
  }
  return buildNumber;
}

export function getBuildNumber(
  runNumber: string | undefined,
  localBuildNumber = () =>
    execFileSync("git", ["rev-list", "--count", "HEAD"], {
      encoding: "utf8",
    }).trim(),
): number {
  return parseBuildNumber(runNumber ?? localBuildNumber());
}
