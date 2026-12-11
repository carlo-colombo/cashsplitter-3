import { Avatar, Style } from "@dicebear/core";
import critters from "@dicebear/styles/critters.json";
import skyline from "@dicebear/styles/skyline.json";

const groupStyle = new Style(skyline);
const personStyle = new Style(critters);

export type AvatarKind = "group" | "person";

export function avatarDataUri(kind: AvatarKind, id: string): string {
  const options = { seed: id, size: 32 };
  return kind === "group"
    ? new Avatar(groupStyle, options).toDataUri()
    : new Avatar(personStyle, options).toDataUri();
}
