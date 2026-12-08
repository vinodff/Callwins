export const sections = ["overview", "shop", "agents", "leads", "follow-ups", "campaigns", "contacts", "calls", "connections", "usage", "settings"] as const;
export type Section = (typeof sections)[number];

export function isSection(value: string): value is Section {
  return (sections as readonly string[]).includes(value);
}

export function sectionHref(section: Section) {
  return section === "overview" ? "/workspace" : "/workspace/" + section;
}
