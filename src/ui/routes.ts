const groupSections = ["manage", "people", "settlement", "updates"] as const;

export type GroupSection = (typeof groupSections)[number];

export type Route =
  | { name: "groups" }
  | { name: "import" }
  | { name: "updates" }
  | { name: "about" }
  | { name: "group"; groupId: string; section: GroupSection | null }
  | { name: "correction"; groupId: string; expenseId: string };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, "").split("?", 1)[0] ?? "";
  const segments = path.split("/").filter(Boolean);

  if (segments.length === 0) {
    return { name: "groups" };
  }
  if (segments.length === 1 && segments[0] === "import") {
    return { name: "import" };
  }
  if (segments.length === 1 && segments[0] === "updates") {
    return { name: "updates" };
  }
  if (segments.length === 1 && segments[0] === "about") {
    return { name: "about" };
  }
  if (segments[0] !== "group") {
    return { name: "groups" };
  }

  const groupId = decodeSegment(segments[1] ?? "");
  if (!groupId) {
    return { name: "groups" };
  }
  if (segments.length === 2) {
    return { name: "group", groupId, section: null };
  }
  if (segments.length === 4 && segments[2] === "correct") {
    const expenseId = decodeSegment(segments[3] ?? "");
    return expenseId
      ? { name: "correction", groupId, expenseId }
      : { name: "groups" };
  }
  if (segments.length !== 3) {
    return { name: "groups" };
  }
  const section = groupSections.find((name) => name === segments[2]);
  return section ? { name: "group", groupId, section } : { name: "groups" };
}

export function formatRoute(route: Route): string {
  switch (route.name) {
    case "groups":
      return "#/";
    case "import":
      return "#/import";
    case "updates":
      return "#/updates";
    case "about":
      return "#/about";
    case "group":
      return `#/group/${encodeURIComponent(route.groupId)}${
        route.section ? `/${route.section}` : ""
      }`;
    case "correction":
      return `#/group/${encodeURIComponent(route.groupId)}/correct/${encodeURIComponent(route.expenseId)}`;
  }
}

function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment) || null;
  } catch {
    return null;
  }
}
