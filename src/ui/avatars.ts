import { Avatar, Style } from "@dicebear/core";
import critters from "@dicebear/styles/critters.json";
import skyline from "@dicebear/styles/skyline.json";

const groupStyle = new Style(skyline);
const personStyle = new Style(critters);

export type AvatarKind = "group" | "person";

// Entries exist only for avatars that were actually rendered, so the cache stays
// bounded to the ids on screen rather than every id in storage.
const cache = new Map<string, string>();

export function avatarDataUri(kind: AvatarKind, id: string): string {
  const key = `${kind}:${id}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;

  const options = { seed: id, size: 32 };
  const uri =
    kind === "group"
      ? new Avatar(groupStyle, options).toDataUri()
      : new Avatar(personStyle, options).toDataUri();
  cache.set(key, uri);
  return uri;
}
