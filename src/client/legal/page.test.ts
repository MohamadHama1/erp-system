// The legal pages carry their English text, so visitors without script can read them and English
// needs no second load (SPEC-privacy §8.1). Every text in them must be the English message it's
// replaced by in the other languages, or the two drift apart.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatDay } from '../lib/dates.ts';
import { formatLocales, lookup } from '../website/i18n.ts';
import en from './locales/en.json';

const names = ['privacy', 'imprint', 'terms'] as const;

const read = (name: string) => readFileSync(new URL(`./${name}.html`, import.meta.url), 'utf8');
const pages = names.map((name) => [name, read(name)] as const);

const decode = (text: string) =>
  text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');
const tidy = (text: string) => decode(text).replace(/\s+/g, ' ').trim();

function tagsOf(html: string) {
  return [...html.matchAll(/<([a-z0-9]+)\b([^>]*)>/g)].map((match) => ({
    name: match[1] ?? '',
    attributes: match[2] ?? '',
    end: (match.index ?? 0) + match[0].length,
  }));
}
const attribute = (attributes: string, name: string) =>
  new RegExp(`\\b${name}="([^"]*)"`).exec(attributes)?.[1];

describe.each(pages)('legal/%s.html', (name, html) => {
  const tags = tagsOf(html);
  const texts = tags.filter((tag) => attribute(tag.attributes, 'data-i18n') !== undefined);

  it('is marked for translation throughout', () => {
    expect(texts.length).toBeGreaterThan(10);
  });

  it.each(texts.map((tag) => [attribute(tag.attributes, 'data-i18n') ?? '', tag] as const))(
    '%s is the English message',
    (key, tag) => {
      // Prettier may break a closing tag over two lines.
      const close = new RegExp(`</${tag.name}\\s*>`, 'g');
      close.lastIndex = tag.end;
      const text = html.slice(tag.end, close.exec(html)?.index);
      expect(text, 'holds only text').not.toContain('<');
      expect(tidy(text)).toBe(lookup(en, key));
    },
  );

  it.each(
    tags.flatMap((tag) => {
      const key = attribute(tag.attributes, 'data-i18n-label');
      return key ? [[key, attribute(tag.attributes, 'aria-label')] as const] : [];
    }),
  )('the label %s is the English message', (key, label) => {
    expect(label && tidy(label)).toBe(lookup(en, key));
  });

  it.each(
    tags.flatMap((tag) => {
      const key = attribute(tag.attributes, 'data-i18n-content');
      return key ? [[key, attribute(tag.attributes, 'content')] as const] : [];
    }),
  )('the meta text %s is the English message', (key, content) => {
    expect(content && tidy(content)).toBe(lookup(en, key));
  });

  it('uses its own title and description', () => {
    expect(html).toContain(`data-i18n="meta.${name}.title"`);
    expect(html).toContain(`data-i18n-content="meta.${name}.description"`);
    expect(html).toContain(`<h1 data-i18n="${name}.title">`);
  });

  it('gives the contact address as a placeholder the server fills in (src/server/http/legal.ts)', () => {
    expect(html).toContain('<a href="mailto:__CONTACT_EMAIL__" dir="ltr">__CONTACT_EMAIL__</a>');
  });

  it('shows the date it last changed, in the form the script gives English', () => {
    const time = /<time datetime="(\d{4}-\d{2}-\d{2})" data-date>([^<]+)<\/time>/.exec(html);
    expect(time).not.toBeNull();
    expect(time?.[2]).toBe(formatDay(time?.[1] ?? '', formatLocales.en));
  });

  it('links to the three legal pages, marking itself as the current one', () => {
    const links = [...html.matchAll(/<a href="\/legal\/(\w+)"([^>]*)>/g)].map((match) => ({
      page: match[1],
      current: (match[2] ?? '').includes('aria-current="page"'),
    }));
    expect(links.map((link) => link.page)).toEqual([...names]);
    expect(links.filter((link) => link.current).map((link) => link.page)).toEqual([name]);
  });

  it('loads nothing from another site: links out are plain links (SPEC-privacy §8.1)', () => {
    for (const tag of tags.filter((tag) => ['script', 'link', 'img'].includes(tag.name))) {
      const source = attribute(tag.attributes, 'src') ?? attribute(tag.attributes, 'href') ?? '';
      expect(source, tag.name).not.toMatch(/^(https?:)?\/\//);
    }
  });
});

describe('the privacy notice', () => {
  const html = read('privacy');

  it('credits DB-IP, as its licence asks (SPEC-privacy §8.1)', () => {
    expect(html).toContain('<a href="https://db-ip.com" dir="ltr">IP Geolocation by DB-IP</a>');
  });

  it('names IMY for complaints', () => {
    expect(html).toContain('<a href="https://www.imy.se/" data-i18n="privacy.rights.imy"');
  });
});
