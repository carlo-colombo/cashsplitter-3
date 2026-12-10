export function parseVersionResponse(value: unknown): number {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("The deployed version response is invalid.");
  }

  const version = (value as { version?: unknown }).version;
  if (
    typeof version !== "number" ||
    !Number.isSafeInteger(version) ||
    version < 0
  ) {
    throw new Error("The deployed version response is invalid.");
  }
  return version;
}
