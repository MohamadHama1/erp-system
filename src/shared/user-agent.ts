// A short name for the browser and system a user agent names, such as "Firefox" and "Windows", for
// the security log page and the alert emails (T24). Only well-known names; anything else is
// undefined, and the caller shows the user agent itself or "unknown".

const browsers: readonly [RegExp, string][] = [
  [/\bEdg(?:e|A|iOS)?\//, 'Edge'],
  [/\b(?:OPR|Opera)\//, 'Opera'],
  [/\bSamsungBrowser\//, 'Samsung Internet'],
  [/\b(?:Firefox|FxiOS)\//, 'Firefox'],
  [/\b(?:Chrome|CriOS)\//, 'Chrome'],
  [/\bSafari\//, 'Safari'],
];

// iPhones say "like Mac OS X" and Android phones say "Linux", so those come first.
const systems: readonly [RegExp, string][] = [
  [/\b(?:iPhone|iPad|iPod)\b/, 'iOS'],
  [/\bAndroid\b/, 'Android'],
  [/\bWindows\b/, 'Windows'],
  [/\bCrOS\b/, 'ChromeOS'],
  [/\bMac OS X\b|\bMacintosh\b/, 'macOS'],
  [/\bLinux\b/, 'Linux'],
];

/** The browser and system a user agent names, when they're ones people know. */
export function browserOf(userAgent: string): { browser: string; system?: string } | undefined {
  const browser = browsers.find(([pattern]) => pattern.test(userAgent))?.[1];
  if (browser === undefined) return undefined;
  const system = systems.find(([pattern]) => pattern.test(userAgent))?.[1];
  return system === undefined ? { browser } : { browser, system };
}
