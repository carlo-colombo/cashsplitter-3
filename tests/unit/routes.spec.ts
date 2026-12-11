import { expect, test } from "vitest";
import { formatRoute, parseRoute } from "../../src/ui/routes";

test("parses the groups, import, updates, and group overview routes", () => {
  expect(parseRoute("")).toEqual({ name: "groups" });
  expect(parseRoute("#")).toEqual({ name: "groups" });
  expect(parseRoute("#/")).toEqual({ name: "groups" });
  expect(parseRoute("#/import")).toEqual({ name: "import" });
  expect(parseRoute("#/updates")).toEqual({ name: "updates" });
  expect(parseRoute("#/group/weekend-trip")).toEqual({
    name: "group",
    groupId: "weekend-trip",
    section: null,
  });
});

test("parses named group sections", () => {
  expect(parseRoute("#/group/weekend-trip/manage")).toEqual({
    name: "group",
    groupId: "weekend-trip",
    section: "manage",
  });
  expect(parseRoute("#/group/weekend-trip/people")).toEqual({
    name: "group",
    groupId: "weekend-trip",
    section: "people",
  });
});

test("round-trips group ids that need URL encoding", () => {
  const route = parseRoute("#/group/a%2Fb%20c/manage");
  expect(route).toEqual({
    name: "group",
    groupId: "a/b c",
    section: "manage",
  });
  expect(formatRoute(route)).toBe("#/group/a%2Fb%20c/manage");
});

test("falls back to groups for unknown or malformed routes", () => {
  expect(parseRoute("#/unknown")).toEqual({ name: "groups" });
  expect(parseRoute("#/group")).toEqual({ name: "groups" });
  expect(parseRoute("#/group/weekend-trip/unknown")).toEqual({
    name: "groups",
  });
  expect(parseRoute("#/group/%E0%A4%A")).toEqual({ name: "groups" });
});

test("formats every route", () => {
  expect(formatRoute({ name: "groups" })).toBe("#/");
  expect(formatRoute({ name: "import" })).toBe("#/import");
  expect(formatRoute({ name: "updates" })).toBe("#/updates");
  expect(
    formatRoute({ name: "group", groupId: "weekend-trip", section: null }),
  ).toBe("#/group/weekend-trip");
  expect(
    formatRoute({
      name: "group",
      groupId: "weekend-trip",
      section: "settlement",
    }),
  ).toBe("#/group/weekend-trip/settlement");
});
