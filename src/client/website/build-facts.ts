// Facts the website takes from the project's own documents when it's built (SPEC-website §5).
// vite.config.ts runs these on security_Rules.md and app.md and passes the results in through
// `define`, so the page never bundles the documents themselves and can't drift from them.

/** A rule heading in security_Rules.md: `**AUTH-1 · …`. */
const ruleHeading = /^\*\*([A-Z]{2,4})-(\d+) ·/gm;

/** The rules in security_Rules.md, by id, in the file's order. */
export function ruleIds(markdown: string): string[] {
  return [...markdown.matchAll(ruleHeading)].map((match) => `${match[1]}-${match[2]}`);
}

/** How many written security rules there are, for "52 written security rules". */
export function countRules(markdown: string): number {
  return ruleIds(markdown).length;
}

/**
 * The modules in app.md §5 whose acceptance criteria are all ticked. A module with no criteria, or
 * with any criterion still open, isn't built.
 */
export function builtModules(appMarkdown: string): string[] {
  const section = /^## 5\.[^\n]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(appMarkdown)?.[1] ?? '';
  const built: string[] = [];
  for (const block of section.split(/^### /m).slice(1)) {
    const id = block.slice(0, block.indexOf('\n')).trim();
    const boxes = [...block.matchAll(/^- \[( |x)\]/gm)].map((match) => match[1]);
    if (boxes.length > 0 && boxes.every((box) => box === 'x')) built.push(id);
  }
  return built;
}

/** The page's text for the rule count, filled in when the site is built. */
export const ruleCountPlaceholder = '%WEBSITE_RULE_COUNT%';

/** A stop's "Being built" label in website.html. */
const buildingLabel = /\n[ \t]*<p class="status" data-building="([a-z]+)"[^>]*>[^<]*<\/p>/g;

/**
 * Fills in website.html's build facts, so visitors without script see them too: the number of
 * security rules, and a "Being built" label only on the stops whose module isn't built.
 */
export function fillWebsiteHtml(
  html: string,
  facts: { ruleCount: number; beingBuilt: readonly string[] },
): string {
  return html
    .replaceAll(ruleCountPlaceholder, String(facts.ruleCount))
    .replace(buildingLabel, (label, stop: string) =>
      facts.beingBuilt.includes(stop) ? label : '',
    );
}
