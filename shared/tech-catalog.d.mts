export type TechEntry = {
  id: string;
  name: string;
  category: string;
  slug: string;
  aliases: string[];
};

export const TECH_CATALOG: TechEntry[];
export function isTechSlug(slug: string): boolean;
export function techById(id: string): TechEntry | null;
export function techBySlug(slug: string): TechEntry | null;
export function searchTechCatalog(
  query: string,
  opts?: { excludeIds?: Iterable<string>; limit?: number },
): TechEntry[];
export function matchTechName(name: string): TechEntry | null;
