// The website's text helpers (SPEC-website §8.3, §10.4): placeholders, untrusted keys, and markup in a
// message staying plain text.
import { describe, expect, it } from 'vitest';
import { languages } from '../lib/preferences.ts';
import { applyText, loadMessages, lookup, translate } from './i18n.ts';
import en from './locales/en.json';

const messages = en;

describe('lookup', () => {
  it('finds a message by its dotted key', () => {
    expect(lookup(messages, 'hero.title')).toBe(en.hero.title);
    expect(lookup(messages, 'screen.field.issue-date')).toBe('Issue date');
  });

  it.each(['hero', 'hero.title.x', '', 'nope', '__proto__', 'constructor', 'hero.toString'])(
    'gives nothing for %s',
    (key) => {
      expect(lookup(messages, key)).toBeUndefined();
    },
  );
});

describe('translate', () => {
  it('fills placeholders', () => {
    expect(translate(messages, 'security.point4', { n: 52 })).toBe(
      '52 written security rules, each with a test that says when it is met.',
    );
  });

  it('leaves a placeholder it has no value for', () => {
    expect(translate(messages, 'security.point4')).toContain('{{n}}');
  });

  it('gives the key back when there is no message', () => {
    expect(translate(messages, 'missing.key')).toBe('missing.key');
  });

  it('puts values in as they are, with nothing interpreted', () => {
    expect(translate(messages, 'staff.minimum', { place: '<b>x</b>', days: '$&' })).toBe(
      'The legal minimum in <b>x</b> is $& days a year on a five-day week.',
    );
  });
});

describe('loadMessages', () => {
  it.each(languages)('loads %s', async (language) => {
    const loaded = await loadMessages(language);
    expect(loaded.meta.title).toMatch(/^ERP System: /);
  });
});

describe('applyText', () => {
  function element(dataset: Record<string, string>) {
    const attributes = new Map<string, string>();
    return {
      dataset,
      textContent: null as string | null,
      setAttribute: (name: string, value: string) => attributes.set(name, value),
      attributes,
      set innerHTML(_value: string) {
        throw new Error('innerHTML must never be used');
      },
    };
  }

  it('sets text, labels and meta content, and markup in a message stays text', () => {
    const hostile = {
      ...messages,
      hero: { ...messages.hero, title: '<img src=x onerror=alert(1)>' },
    };
    const title = element({ i18n: 'hero.title' });
    const nav = element({ i18nLabel: 'floors.label' });
    const meta = element({ i18nContent: 'meta.description' });
    const rules = element({ i18n: 'security.point4' });
    const byAttribute: Record<string, ReturnType<typeof element>[]> = {
      '[data-i18n]': [title, rules],
      '[data-i18n-label]': [nav],
      '[data-i18n-content]': [meta],
    };
    applyText({ querySelectorAll: (selector) => byAttribute[selector] ?? [] }, hostile, { n: 52 });

    expect(title.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(nav.attributes.get('aria-label')).toBe('Floors');
    expect(meta.attributes.get('content')).toBe(en.meta.description);
    expect(rules.textContent).toMatch(/^52 written/);
  });
});
