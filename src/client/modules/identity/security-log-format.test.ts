import { describe, expect, it } from 'vitest';
import { securityEventNames } from '../../../shared/security-events.ts';
import en from '../../i18n/en.json';
import { browserOf } from '../../../shared/user-agent.ts';
import { alertKinds, eventGroups, signInMethods, windowOf } from './security-log-format.ts';

describe('the event filter (T24)', () => {
  it('lists every event once', () => {
    const listed = Object.values(eventGroups).flat();
    expect([...listed].sort()).toEqual([...securityEventNames].sort());
  });

  it('has a name in plain words for every event and group', () => {
    const { events, groups } = en.identity.securityLog;
    expect(Object.keys(events).sort()).toEqual([...securityEventNames].sort());
    expect(Object.keys(groups).sort()).toEqual(Object.keys(eventGroups).sort());
  });

  it('has a name for every sign-in method and every alert an Owner can see', () => {
    const { methods, alerts } = en.identity.securityLog;
    expect(Object.keys(methods).sort()).toEqual([...signInMethods].sort());
    expect(Object.keys(alerts).sort()).toEqual([...alertKinds].sort());
  });
});

describe('browserOf', () => {
  it.each([
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      { browser: 'Edge', system: 'Windows' },
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      { browser: 'Chrome', system: 'Windows' },
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.6; rv:133.0) Gecko/20100101 Firefox/133.0',
      { browser: 'Firefox', system: 'macOS' },
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      { browser: 'Safari', system: 'iOS' },
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
      { browser: 'Samsung Internet', system: 'Android' },
    ],
    [
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      { browser: 'Chrome', system: 'Linux' },
    ],
    ['Mozilla/5.0 (compatible) Firefox/133.0', { browser: 'Firefox' }],
  ])('names %s', (userAgent, expected) => {
    expect(browserOf(userAgent)).toEqual(expected);
  });

  it.each(['curl/8.10.1', 'lightMyRequest', ''])('names nothing for %j', (userAgent) => {
    expect(browserOf(userAgent)).toBeUndefined();
  });
});

describe('windowOf', () => {
  it('covers whole local days, from the start of the first to the end of the last', () => {
    expect(windowOf('2026-12-01', '2026-12-11')).toEqual({
      from: new Date(2026, 11, 1).toISOString(),
      to: new Date(2026, 11, 12).toISOString(),
    });
  });

  it('runs past the end of a month', () => {
    expect(windowOf('', '2026-12-31').to).toBe(new Date(2027, 0, 1).toISOString());
  });

  it('leaves out an empty field', () => {
    expect(windowOf('', '')).toEqual({});
    expect(windowOf('2026-12-01', '')).toEqual({ from: new Date(2026, 11, 1).toISOString() });
  });
});
