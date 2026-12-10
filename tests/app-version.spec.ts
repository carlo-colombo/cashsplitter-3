import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { parseVersionResponse } from "../src/pwa/version";
import { getBuildNumber, parseBuildNumber } from "../vite/app-version";

test("uses the Actions run number and falls back to the local commit count", () => {
  let localCountRead = false;
  expect(
    getBuildNumber("48504371715", () => {
      localCountRead = true;
      return "27";
    }),
  ).toBe(48504371715);
  expect(localCountRead).toBe(false);

  const localCount = execFileSync("git", ["rev-list", "--count", "HEAD"], {
    encoding: "utf8",
  }).trim();
  expect(getBuildNumber(undefined)).toBe(Number(localCount));
});

test("rejects build numbers outside non-negative safe integers", () => {
  for (const value of ["", "-1", "1.5", "not-a-number", "9007199254740992"]) {
    expect(() => parseBuildNumber(value)).toThrow();
  }
  expect(parseBuildNumber("0")).toBe(0);
});

test("validates deployed version responses", () => {
  expect(parseVersionResponse({ version: 0 })).toBe(0);
  expect(parseVersionResponse({ version: 48504371715 })).toBe(48504371715);

  for (const value of [
    null,
    [],
    { version: "12" },
    { version: -1 },
    { version: 1.5 },
    { version: Number.MAX_SAFE_INTEGER + 1 },
    {},
  ]) {
    expect(() => parseVersionResponse(value)).toThrow(
      "The deployed version response is invalid.",
    );
  }
});
