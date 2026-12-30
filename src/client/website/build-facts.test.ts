// The facts taken from the project's documents (SPEC-website §5, §10.4): the rule count and which
// modules are built, checked against security_Rules.md and app.md themselves.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  builtModules,
  countRules,
  fillWebsiteHtml,
  ruleCountPlaceholder,
  ruleIds,
} from './build-facts.ts';
import { moduleStops, stopModules, stopsBeingBuilt } from './modules.ts';

const rules = readFileSync(new URL('../../../security_Rules.md', import.meta.url), 'utf8');
const app = readFileSync(new URL('../../../app.md', import.meta.url), 'utf8');

describe('the rule count', () => {
  const ids = ruleIds(rules);

  it('counts every rule heading in security_Rules.md, once', () => {
    expect(countRules(rules)).toBe(ids.length);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(50);
  });

  it('finds each group numbered from 1 with no gaps, so no heading was missed', () => {
    const groups = new Map<string, number[]>();
    for (const id of ids) {
      const [prefix = '', number = ''] = id.split('-');
      groups.set(prefix, [...(groups.get(prefix) ?? []), Number(number)]);
    }
    for (const [prefix, numbers] of groups) {
      const sorted = [...numbers].sort((a, b) => a - b);
      expect(sorted, prefix).toEqual(sorted.map((_, i) => i + 1));
    }
  });

  it('agrees with every range in the compliance mapping', () => {
    for (const [, prefix, last] of rules.matchAll(/^\| ([A-Z]{2,4})-1…(\d+) \|/gm)) {
      expect(ids.filter((id) => id.startsWith(`${prefix}-`))).toHaveLength(Number(last));
    }
  });

  it('ignores rule ids mentioned outside a heading', () => {
    expect(countRules('**AUTH-1 · A rule.**\nSee AUTH-2 and **AUTH-3** later.\n')).toBe(1);
  });
});

describe('the built modules', () => {
  const sample = [
    '## 4. Before',
    '### ignored',
    '- [x] Not in §5.',
    '## 5. V1 scope and acceptance criteria per module',
    '### done',
    '- [x] One.',
    '- [x] **Two:**',
    '  - a detail with no box',
    '### open',
    '- [x] One.',
    '- [ ] Two.',
    '### empty',
    'No criteria yet.',
    '## 6. After',
    '### later',
    '- [x] Not in §5 either.',
  ].join('\n');

  it('are the §5 modules with every criterion ticked', () => {
    expect(builtModules(sample)).toEqual(['done']);
  });

  it('come from app.md', () => {
    const built = builtModules(app);
    expect(built).toContain('jurisdiction');
    expect(built).toContain('identity');
    expect(built).toContain('website'); // the demo company was its last open criterion (T24d)
  });

  it('name a real module of app.md §5 for every stop', () => {
    const headings = [...app.matchAll(/^### (\S+)$/gm)].map((match) => match[1]);
    for (const stop of moduleStops) expect(headings).toContain(stopModules[stop]);
  });

  it('mark a stop "Being built" exactly while its module has an open criterion', () => {
    const built = builtModules(app);
    const open = moduleStops.filter((stop) => !built.includes(stopModules[stop]));
    expect(stopsBeingBuilt(built)).toEqual(open);
    expect(stopsBeingBuilt([...built, ...Object.values(stopModules)])).toEqual([]);
  });
});

describe('the website page', () => {
  const html = readFileSync(new URL('../website.html', import.meta.url), 'utf8');

  it('has one "Being built" label for each module stop, and one rule count', () => {
    for (const stop of moduleStops) {
      expect(html.split(`data-building="${stop}"`).length - 1, stop).toBe(1);
    }
    expect(html.split(ruleCountPlaceholder).length - 1).toBe(1);
  });

  it('keeps the labels of the stops being built and removes the others', () => {
    const filled = fillWebsiteHtml(html, { ruleCount: 52, beingBuilt: ['tasks', 'staff'] });
    expect([...filled.matchAll(/data-building="([a-z]+)"/g)].map((match) => match[1])).toEqual([
      'tasks',
      'staff',
    ]);
    expect(filled).not.toContain(ruleCountPlaceholder);
    expect(filled).toContain('52 written security rules');
  });

  it('removes every label once every module is built', () => {
    const filled = fillWebsiteHtml(html, { ruleCount: 52, beingBuilt: [] });
    expect(filled).not.toContain('data-building');
    expect(filled).not.toContain('Being built');
  });
});
