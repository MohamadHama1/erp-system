// website.html carries its English text, so visitors without script can read it and English needs no
// second load (SPEC-website §7). Every text in it must be the English message it's replaced by in the
// other languages, or the two drift apart.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ruleCountPlaceholder } from './build-facts.ts';
import { lookup } from './i18n.ts';
import en from './locales/en.json';

const html = readFileSync(new URL('../website.html', import.meta.url), 'utf8');

const decode = (text: string) =>
  text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');
const tidy = (text: string) => decode(text).replace(/\s+/g, ' ').trim();
/** The English message as the page shows it before the build fills in the facts. */
const english = (key: string) => lookup(en, key)?.replaceAll('{{n}}', ruleCountPlaceholder);

const tags = [...html.matchAll(/<([a-z0-9]+)\b([^>]*)>/g)].map((match) => ({
  name: match[1] ?? '',
  attributes: match[2] ?? '',
  end: (match.index ?? 0) + match[0].length,
}));
const attribute = (attributes: string, name: string) =>
  new RegExp(`\\b${name}="([^"]*)"`).exec(attributes)?.[1];

describe('the page’s English text', () => {
  const texts = tags.filter((tag) => attribute(tag.attributes, 'data-i18n') !== undefined);

  it('is marked for translation throughout', () => {
    expect(texts.length).toBeGreaterThan(60);
  });

  it.each(texts.map((tag) => [attribute(tag.attributes, 'data-i18n') ?? '', tag] as const))(
    '%s is the English message',
    (key, tag) => {
      // Prettier may break a closing tag over two lines.
      const close = new RegExp(`</${tag.name}\\s*>`, 'g');
      close.lastIndex = tag.end;
      const text = html.slice(tag.end, close.exec(html)?.index);
      expect(text, 'holds only text').not.toContain('<');
      expect(tidy(text)).toBe(english(key));
    },
  );

  it.each(
    tags.flatMap((tag) => {
      const key = attribute(tag.attributes, 'data-i18n-label');
      return key ? [[key, attribute(tag.attributes, 'aria-label')] as const] : [];
    }),
  )('the label %s is the English message', (key, label) => {
    expect(label && tidy(label)).toBe(english(key));
  });

  it.each(
    tags.flatMap((tag) => {
      const key = attribute(tag.attributes, 'data-i18n-content');
      return key ? [[key, attribute(tag.attributes, 'content')] as const] : [];
    }),
  )('the meta text %s is the English message', (key, content) => {
    expect(content && tidy(content)).toBe(english(key));
  });
});
