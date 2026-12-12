import { expect, test } from "vitest";
import { avatarDataUri } from "../../src/ui/avatars";

test("the same id yields the same avatar SVG", () => {
  expect(avatarDataUri("group", "group-1")).toBe(
    avatarDataUri("group", "group-1"),
  );
  expect(avatarDataUri("person", "person-1")).toBe(
    avatarDataUri("person", "person-1"),
  );
});

test("a repeated call returns the identical cached string", () => {
  const first = avatarDataUri("group", "group-cached");
  const second = avatarDataUri("group", "group-cached");
  expect(second).toBe(first);
});

test("the cache key separates kinds that share an id", () => {
  expect(avatarDataUri("group", "shared-id")).not.toBe(
    avatarDataUri("person", "shared-id"),
  );
});

test("different ids yield different avatar SVGs", () => {
  expect(avatarDataUri("group", "group-1")).not.toBe(
    avatarDataUri("group", "group-2"),
  );
  expect(avatarDataUri("person", "person-1")).not.toBe(
    avatarDataUri("person", "person-2"),
  );
});
