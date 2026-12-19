// The website's second chunk, loaded right after the first paint: the country facts and the
// screens, with the jurisdiction module they're computed from (SPEC-website §7).
export { countryFacts, minimumLine } from './facts.ts';
export { buildScreen, describeScreen, isScreen, screenIds } from './screens/index.ts';
export type { ScreenContext, ScreenId } from './screens/index.ts';
