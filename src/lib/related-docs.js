import { parseDocsSections, docsSlugToUrl } from "./docs-sections.js";

// Reuse links chosen by the authors. Prefer another guide which points here
// or shares multiple specific references, excluding ubiquitous hub links.
export function relatedDocs(menu, references) {
  const section = new Map(parseDocsSections(menu).flatMap(({ title, slugs }) =>
    slugs.map(slug => [docsSlugToUrl(slug), title])));
  const guides = [...section.keys()].filter(url => url !== "/docs" && url !== "/docs/changelog");
  const targets = new Map(guides.map(url => [url, new Set(references[url] ?? [])]));
  const frequency = new Map();
  for (const links of targets.values()) {
    for (const link of links) frequency.set(link, (frequency.get(link) ?? 0) + 1);
  }
  return new Map(guides.map(url => {
    const matches = [];
    for (const [other, links] of targets) {
      if (other === url) continue;
      const shared = [...targets.get(url)].filter(link => links.has(link) && frequency.get(link) <= 15);
      if (!links.has(url) && shared.length < 2) continue;
      const overlap = shared.reduce((sum, link) => sum + 1 / frequency.get(link), 0);
      const direct = (links.has(url) ? 1 : 0) + (targets.get(url).has(other) ? 1 : 0);
      const weight = section.get(url) === section.get(other) ? 1.5 : 1;
      matches.push({ url: other, score: (direct + overlap) * weight });
    }
    return [url, matches.sort((a, b) => b.score - a.score || a.url.localeCompare(b.url)).slice(0, 3).map(item => item.url)];
  }));
}
