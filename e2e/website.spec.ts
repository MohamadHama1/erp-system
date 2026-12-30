// The public website at `/` (SPEC-website §10.4), against the production build and its CSP. The
// shared fixture fails a test on any page error, console error or CSP violation, so every visit here
// also checks the world, the calm version, Arabic and Germany for those.
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { builtModules, countRules } from '../src/client/website/build-facts.ts';
import { stopsBeingBuilt } from '../src/client/website/modules.ts';
import { stopIds, type StopId } from '../src/client/website/timeline.ts';
import { expect as baseExpect, test } from './fixtures.ts';

const desktop = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };
const ruleCount = countRules(readFileSync('security_Rules.md', 'utf8'));
const beingBuilt = stopsBeingBuilt(builtModules(readFileSync('app.md', 'utf8')));
const html = (page: Page) => page.locator('html');

// CI draws WebGL in software, a few frames a second, so the camera takes seconds where a GPU takes
// a fraction of one, and the page can't react while the world starts. Every test here gets more than
// Playwright's default 30 seconds, and every wait more than its 5. How fast the page is has tests of
// its own (website-performance.spec.ts).
test.describe.configure({ timeout: 90_000 });
const expect = baseExpect.configure({ timeout: 30_000 });
const floors = (page: Page) => page.getByRole('navigation', { name: 'Floors' });

/** Opens the header's menu, which it has up to 832 pixels wide, unless it's open already. */
async function openMenu(page: Page): Promise<void> {
  if ((page.viewportSize()?.width ?? 0) > 832) return;
  const menu = page.getByRole('button', { name: 'Menu' });
  // The header stays hidden until its fonts arrive: wait for it, rather than skip the menu.
  await expect(menu).toBeVisible();
  if ((await menu.getAttribute('aria-expanded')) !== 'true') await menu.click();
}

/** Chooses a country in the header, opening the menu first on a phone. */
async function chooseCountryInBar(page: Page, name: string): Promise<void> {
  await openMenu(page);
  await page.locator('.bar').getByRole('radio', { name }).click();
}

/** The header's country, which is inside the closed menu on a phone. */
const barCountry = (page: Page, code: 'SE' | 'DE') => page.locator(`.bar [data-country="${code}"]`);

/** Counts animation frames from the first script on, so a test can tell when drawing stops. */
async function countFrames(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const counted = window as Window & { framesDrawn?: number };
    counted.framesDrawn = 0;
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => {
      counted.framesDrawn = (counted.framesDrawn ?? 0) + 1;
      return request(callback);
    };
  });
}

const framesDrawn = (page: Page) =>
  page.evaluate(() => (window as Window & { framesDrawn?: number }).framesDrawn ?? 0);

/**
 * Waits until no frame has been asked for in half a second: the camera has settled. Its easing caps
 * each frame's step at 50 ms, so it settles in a set number of frames (about 20 for one stop). That's
 * a third of a second on a phone, and 10 to 20 seconds when CI draws in software at two frames a
 * second, more on a busy runner.
 */
async function settled(page: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        const before = await framesDrawn(page);
        await page.waitForTimeout(500);
        return (await framesDrawn(page)) - before;
      },
      { timeout: 30_000 },
    )
    .toBe(0);
}

/** The facts are filled in, so the page's script and its content have loaded. */
async function factsReady(page: Page): Promise<void> {
  // Loading takes seconds on a busy CI runner, as in the performance tests.
  await expect(page.locator('[data-facts] dd')).toHaveCount(7);
}

/** The world is drawn and the facts are filled in. */
async function worldReady(page: Page): Promise<void> {
  // three.js loads after the first paint and compiles its shaders in software on CI.
  await expect(page.locator('[data-world]')).toHaveClass(/is-ready/);
  await factsReady(page);
}

/** Takes the camera to a stop through the address, as a deep link does. */
async function goToStop(page: Page, id: StopId): Promise<void> {
  await page.evaluate((stop) => (window.location.hash = stop), id);
  await expect(html(page)).toHaveAttribute('data-stop', id);
  await settled(page);
}

interface Measured {
  readonly text: string;
  readonly ratio: number;
  readonly needed: number;
}

/**
 * The contrast of each line of copy at the current stop, and of the header and the lift panel over
 * the world, against the brightest of what's behind it: the text is made transparent, the page
 * photographed, and the 98th-percentile brightest pixel under each element compared with the text's
 * colour (WCAG 1.4.3).
 */
async function textContrast(page: Page): Promise<Measured[]> {
  const targets = await page.evaluate(() => {
    const shown = [...document.querySelectorAll<HTMLElement>('.copy [data-stop]')].filter(
      (block) => Number(getComputedStyle(block).opacity) > 0.95,
    );
    const opaque = (el: Element) => {
      let opacity = 1;
      for (let node: Element | null = el; node; node = node.parentElement) {
        opacity *= Number(getComputedStyle(node).opacity);
      }
      return opacity > 0.95;
    };
    const chrome = [
      ...document.querySelectorAll<HTMLElement>(
        '.bar :is(.wordmark__name, .bar__link, .country button, .lang select), .lift__display, .lift [aria-current="true"], .foot a',
      ),
    ].filter((el) => {
      const box = el.getBoundingClientRect();
      return (
        box.width > 2 &&
        box.height > 2 &&
        getComputedStyle(el).visibility === 'visible' &&
        opaque(el)
      );
    });
    const elements = [
      ...shown.flatMap((block) => [
        ...block.querySelectorAll<HTMLElement>('h1, h2, p:not(.status, .actions), li, dt, dd'),
      ]),
      ...chrome,
    ];
    // The header's and the lift's text by its own box: their controls carry marks beside the text,
    // such as the lift's floor dot, that aren't behind it.
    const textBox = (el: HTMLElement) => {
      if (!chrome.includes(el) || el instanceof HTMLSelectElement)
        return el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect();
    };
    // Colours, sizes and opacity first: computed styles are live, and change once the text is hidden.
    const measured = elements.map((el) => {
      const style = getComputedStyle(el);
      const box = textBox(el);
      let opacity = 1;
      for (let node: Element | null = el; node; node = node.parentElement) {
        opacity *= Number(getComputedStyle(node).opacity);
      }
      const size = parseFloat(style.fontSize);
      const bold = Number(style.fontWeight) >= 700;
      return {
        text: (el.textContent ?? '').trim().slice(0, 40),
        colour: style.color,
        opacity,
        box: { x: box.x, y: box.y, width: box.width, height: box.height },
        large: size >= 24 || (bold && size >= 18.66),
      };
    });
    // Hidden at once: a colour transition would still show the text in the photograph.
    for (const el of elements) {
      for (const part of [el, ...el.querySelectorAll<HTMLElement>('*')]) {
        if (part.dataset.contrastColour !== undefined) continue;
        part.dataset.contrastColour = part.style.color;
        part.style.transition = 'none';
        part.style.color = 'transparent';
      }
    }
    return measured;
  });
  const shot = (await page.screenshot({ scale: 'css' })).toString('base64');
  return page.evaluate(
    async ({ shot, targets }) => {
      for (const part of document.querySelectorAll<HTMLElement>('[data-contrast-colour]')) {
        part.style.color = part.dataset.contrastColour ?? '';
        part.style.transition = '';
        delete part.dataset.contrastColour;
      }
      const image = new Image();
      image.src = `data:image/png;base64,${shot}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('No 2D canvas');
      context.drawImage(image, 0, 0);
      const channel = (value: number) => {
        const c = value / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      const luminance = (r: number, g: number, b: number) =>
        0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
      return targets.map(({ text, colour, opacity, box, large }) => {
        const [r = 0, g = 0, b = 0] = (colour.match(/[\d.]+/g) ?? []).map(Number);
        const x = Math.max(0, Math.floor(box.x));
        const y = Math.max(0, Math.floor(box.y));
        const width = Math.min(canvas.width - x, Math.ceil(box.width));
        const height = Math.min(canvas.height - y, Math.ceil(box.height));
        const pixels = context.getImageData(x, y, Math.max(1, width), Math.max(1, height)).data;
        const behind: [number, number, number, number][] = [];
        for (let i = 0; i < pixels.length; i += 4) {
          const pixel = [pixels[i] ?? 0, pixels[i + 1] ?? 0, pixels[i + 2] ?? 0] as const;
          behind.push([luminance(...pixel), ...pixel]);
        }
        behind.sort((one, other) => one[0] - other[0]);
        const [bright = 0, br = 0, bg = 0, bb = 0] = behind[Math.floor(behind.length * 0.98)] ?? [];
        // Translucent text shows some of the background through it.
        const ink = luminance(
          opacity * r + (1 - opacity) * br,
          opacity * g + (1 - opacity) * bg,
          opacity * b + (1 - opacity) * bb,
        );
        const ratio = (Math.max(ink, bright) + 0.05) / (Math.min(ink, bright) + 0.05);
        return { text, ratio: Math.round(ratio * 100) / 100, needed: large ? 3 : 4.5 };
      });
    },
    { shot, targets },
  );
}

for (const viewport of [desktop, phone]) {
  test.describe(`the website at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test('opens on the headline, and its actions lead into the app', async ({ page }) => {
      await page.goto('/');
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: "One place to run a Swedish or German company's week.",
        }),
      ).toBeVisible();
      // On a phone, Log in is in the menu.
      await openMenu(page);
      await expect(page.locator('.bar').getByRole('link', { name: 'Log in' })).toHaveAttribute(
        'href',
        '/login',
      );
      await page.locator('.block--hero').getByRole('link', { name: 'Create your company' }).click();
      await expect(page).toHaveURL('/signup');
      await page.goBack();
      await openMenu(page);
      await page.locator('.bar').getByRole('link', { name: 'Log in' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
      // Back to the website from the app: a full page load, not a route inside the app.
      await page.locator('.public-brand').click();
      await expect(page).toHaveURL('/');
      await expect(page.locator('main.copy')).toBeVisible();
    });

    test('links its footer to the legal pages and the source code', async ({ page }) => {
      await page.goto('/?calm');
      const legal = page.getByRole('navigation', { name: 'Legal' });
      // The pages themselves are tested in legal.spec.ts.
      for (const [name, href] of [
        ['Privacy', '/legal/privacy'],
        ['Imprint', '/legal/imprint'],
        ['Terms', '/legal/terms'],
        ['Source code', 'https://github.com/MohamadHama1/erp-system'],
      ] as const) {
        await expect(legal.getByRole('link', { name })).toHaveAttribute('href', href);
      }
    });

    test('never scrolls sideways, from 360 pixels up, in every language', async ({ page }) => {
      for (const width of [360, viewport.width]) {
        await page.setViewportSize({ width, height: viewport.height });
        for (const language of ['en', 'sv', 'de', 'ar']) {
          await page.goto(`/?lang=${language}`);
          await expect(html(page)).not.toHaveClass(/is-translating/);
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );
          expect(overflow, `${language} at ${width}`).toBe(0);
        }
      }
    });

    test('shows the facts, the rule count and which modules are being built, from the project itself', async ({
      page,
    }) => {
      await page.goto('/?calm');
      await expect(page.getByText(`${ruleCount} written security rules`)).toBeVisible();
      const labelled = await page
        .locator('[data-building]')
        .evaluateAll((labels) => labels.map((label) => label.getAttribute('data-building')));
      expect(labelled).toEqual(beingBuilt);
      await expect(page.locator('[data-facts] dt')).toHaveText([
        'VAT rates',
        'Currency',
        'Small-business exemption',
        'Required fields, standard invoice',
        /^Public holidays in \d{4}$/,
        'Minimum leave',
        'Books kept for',
      ]);
    });

    test('changes the facts and every screen with the country', async ({ page }) => {
      await page.goto('/?calm');
      await expect(page.locator('[data-facts] dd').first()).toHaveText('25% · 12% · 6%');
      const screens = page.locator('.calm-screen[data-screen]');
      await expect(screens.first()).toHaveAttribute('aria-label', /Nordvik & Lund AB/);
      await page.locator('.peak-switch').getByRole('radio', { name: 'Germany' }).click();
      await expect(page.locator('[data-facts] dd').first()).toHaveText('19% · 7%');
      await expect(page.locator('[data-facts] dd').nth(1)).toHaveText('EUR');
      for (const id of [
        'dashboard',
        'tasks',
        'customers',
        'invoices',
        'expenses',
        'calendar',
        'staff',
      ]) {
        await expect(page.locator(`[data-screen="${id}"]`), id).toContainText(
          'Bergmann Haustechnik GmbH',
        );
        await expect(page.locator(`[data-screen="${id}"]`), id).not.toContainText('Nordvik');
      }
      // Both switches show the same country, and the language is untouched.
      await expect(barCountry(page, 'DE')).toHaveAttribute('aria-checked', 'true');
      await expect(html(page)).toHaveAttribute('lang', 'en');
    });

    test('asks nothing of the API', async ({ page }) => {
      const api: string[] = [];
      page.on('request', (request) => {
        if (new URL(request.url()).pathname.startsWith('/api')) api.push(request.url());
      });
      await page.goto('/');
      await factsReady(page);
      await page.mouse.wheel(0, 3000);
      await chooseCountryInBar(page, 'Germany');
      await page.waitForTimeout(500);
      expect(api).toEqual([]);
    });

    test('opens a deep link at its stop, and in the calm version at its section', async ({
      page,
    }) => {
      await page.goto('/#invoices');
      await expect(html(page)).toHaveAttribute('data-stop', 'invoices');
      // The lift panel is hidden on phones, but still marks the stop.
      await expect(page.locator('.lift [data-stop-link="invoices"]')).toHaveAttribute(
        'aria-current',
        'true',
      );
      await page.goto('/?calm#calendar');
      await expect(
        page.getByRole('heading', { name: 'A calendar that knows who is free.' }),
      ).toBeInViewport();
    });

    test('remembers a chosen language for sign-in, but not one from the address', async ({
      page,
    }) => {
      await page.goto('/?lang=de');
      await expect(html(page)).toHaveAttribute('lang', 'de');
      await expect(barCountry(page, 'DE')).toHaveAttribute('aria-checked', 'true');
      expect(await page.evaluate(() => localStorage.getItem('erp.language'))).toBeNull();

      await page.goto('/');
      await openMenu(page);
      await page.getByRole('combobox', { name: 'Language' }).selectOption('ar');
      await expect(html(page)).toHaveAttribute('dir', 'rtl');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        'مكان واحد لإدارة أسبوع شركة سويدية أو ألمانية.',
      );
      expect(await page.evaluate(() => localStorage.getItem('erp.language'))).toBe('ar');
      await page.goto('/login');
      await expect(html(page)).toHaveAttribute('lang', 'ar');
    });

    test('has no WCAG 2.2 AA problem an automatic check can find', async ({ page }) => {
      for (const address of ['/', '/?calm', '/?calm&lang=ar&country=DE']) {
        await page.goto(address);
        await factsReady(page);
        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        expect(
          results.violations.map((violation) => violation.id),
          address,
        ).toEqual([]);
      }
    });

    test('keeps the copy and the header readable over the world at every stop', async ({
      page,
    }) => {
      // Eleven stops, each settled and photographed. CI draws WebGL in software, at a few frames a
      // second at 1440 × 900, so the camera takes seconds to settle at each stop.
      test.setTimeout(480_000);
      await countFrames(page);
      await page.goto('/');
      await worldReady(page);
      for (const id of stopIds.filter((stop) => stop !== 'lift')) {
        await goToStop(page, id);
        for (const line of await textContrast(page)) {
          expect.soft(line.ratio, `${id}: ${line.text}`).toBeGreaterThanOrEqual(line.needed);
        }
      }
    });

    test('shows each calm screen whole inside its frame, in both directions', async ({ page }) => {
      for (const address of ['/?calm', '/?calm&lang=ar&country=DE']) {
        await page.goto(address);
        const screens = page.locator('.calm-screen[role="img"]');
        await expect(screens).toHaveCount(9);
        const misplaced = await screens.evaluateAll((boxes) =>
          boxes.flatMap((box) => {
            const frame = box.getBoundingClientRect();
            const screen = box.firstElementChild?.getBoundingClientRect();
            if (!screen) return [`${box.dataset.screen}: empty`];
            const off = Math.max(
              Math.abs(screen.left - frame.left),
              Math.abs(screen.right - frame.right),
              Math.abs(screen.top - frame.top),
            );
            return off > 1 ? [`${box.dataset.screen}: ${Math.round(off)} px off`] : [];
          }),
        );
        expect(misplaced, address).toEqual([]);
      }
    });

    test("keeps the calm version's sign readable", async ({ page }) => {
      for (const address of ['/?calm', '/?calm&lang=ar']) {
        await page.goto(address);
        const sign = page.locator('.calm-screen[data-screen="languages"][role="img"]');
        await expect(sign).toBeVisible();
        // Each word at least 16 px tall: the copy's own type must not reach into the sign.
        const lines = await sign.locator('p').evaluateAll((words) =>
          words.map((word) => {
            // The text's own box, without the line's spacing.
            const range = document.createRange();
            range.selectNodeContents(word);
            return range.getBoundingClientRect().height;
          }),
        );
        expect(Math.min(...lines), address).toBeGreaterThanOrEqual(16);
      }
    });
  });
}

test.describe('the close and its footer', () => {
  for (const size of [{ width: 360, height: 640 }, phone, desktop]) {
    test(`keeps every footer link clear and tappable at ${size.width} × ${size.height}`, async ({
      page,
    }) => {
      test.setTimeout(90_000); // four languages, each settled
      await page.setViewportSize(size);
      await countFrames(page);
      for (const language of ['en', 'sv', 'de', 'ar']) {
        await page.goto(`/?lang=${language}#close`);
        await worldReady(page);
        await expect(html(page)).toHaveAttribute('data-stop', 'close');
        await settled(page);
        const problems = await page.evaluate(() => {
          const found: string[] = [];
          const bar = document.querySelector('.bar')?.getBoundingClientRect();
          const close = document
            .querySelector('.copy [data-stop="close"]')
            ?.getBoundingClientRect();
          const footnote = document.querySelector('.footnote')?.getBoundingClientRect();
          if (!bar || !close || !footnote) return ['the close is missing'];
          if (close.top < bar.bottom) found.push('the close runs under the bar');
          for (const link of document.querySelectorAll<HTMLAnchorElement>('.foot a')) {
            const box = link.getBoundingClientRect();
            if (box.top < footnote.bottom) found.push(`${link.textContent} overlaps the close`);
            const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
            if (!hit || !link.contains(hit)) found.push(`${link.textContent} can't be tapped`);
          }
          return found;
        });
        expect(problems, language).toEqual([]);
      }
    });
  }
});

test.describe("the peak's facts on a 360 px phone", () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test('wrap in two lines at most in the calm version, and three in the world', async ({
    page,
  }) => {
    test.setTimeout(120_000); // sixteen page loads, half of them with the world
    for (const [mode, most] of [
      ['?calm&', 2],
      ['?', 3],
    ] as const) {
      for (const country of ['SE', 'DE']) {
        for (const language of ['en', 'sv', 'de', 'ar']) {
          await page.goto(`/${mode}lang=${language}&country=${country}`);
          await factsReady(page);
          const lines = await page.locator('[data-facts] dd').evaluateAll((values) =>
            values.map((value) => {
              const range = document.createRange();
              range.selectNodeContents(value);
              return new Set([...range.getClientRects()].map((line) => Math.round(line.bottom)))
                .size;
            }),
          );
          expect(Math.max(...lines), `${mode}${language} ${country}`).toBeLessThanOrEqual(most);
        }
      }
    }
  });
});

test.describe('the website at 1440 × 900', () => {
  test.use({ viewport: desktop });

  test('stops drawing once the camera settles', async ({ page }) => {
    await countFrames(page);
    await page.goto('/');
    await worldReady(page);
    await settled(page);
    await page.mouse.wheel(0, 1200);
    await expect.poll(() => framesDrawn(page)).toBeGreaterThan(0);
    await settled(page);
    const still = await framesDrawn(page);
    await page.waitForTimeout(1000);
    expect(await framesDrawn(page)).toBe(still);
  });

  test('moves the camera to a floor from the lift panel and focuses its heading', async ({
    page,
  }) => {
    await page.goto('/');
    await worldReady(page);
    await floors(page).getByRole('link', { name: 'Calendar' }).click();
    await expect(
      page.getByRole('heading', { name: 'A calendar that knows who is free.' }),
    ).toBeFocused();
    // The camera passes every floor on the way, which takes seconds when drawn in software.
    await expect(html(page)).toHaveAttribute('data-stop', 'calendar');
    await expect(page).toHaveURL('/#calendar');
    // By keyboard too.
    await floors(page).getByRole('link', { name: 'Security' }).focus();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('heading', { name: 'Built as if it held real money.' }),
    ).toBeFocused();
  });

  test('marks the floor it moves to in the calm version, short sections too', async ({ page }) => {
    await page.goto('/?calm');
    await factsReady(page);
    // Up to a short section too: it never reaches the middle of the view on the way.
    for (const [name, id] of [
      ['Security', 'security'],
      ['Languages', 'languages'],
      ['Two countries', 'rules'],
      ['Languages', 'languages'],
      ['Calendar', 'calendar'],
    ] as const) {
      await floors(page).getByRole('link', { name }).click();
      await expect(html(page)).toHaveAttribute('data-stop', id);
      await expect(floors(page).getByRole('link', { name })).toHaveAttribute(
        'aria-current',
        'true',
      );
    }
  });

  test('reaches every control in order by keyboard, and never focuses hidden copy', async ({
    page,
  }) => {
    // The camera travels to each focused block: seconds each where WebGL is drawn in software (CI).
    test.setTimeout(180_000);
    await page.goto('/');
    await worldReady(page);
    const order: string[] = [];
    for (let presses = 0; presses < 40; presses += 1) {
      await page.keyboard.press('Tab');
      const focused = await page.evaluate(() => {
        const el = document.activeElement;
        if (!(el instanceof HTMLElement) || el === document.body) return null;
        // A select's name is its label's own text, without the options inside the label.
        const label =
          el instanceof HTMLSelectElement ? el.labels[0]?.firstElementChild?.textContent : null;
        return {
          name: (label ?? el.getAttribute('aria-label') ?? el.textContent ?? '').trim(),
          block: el.closest<HTMLElement>('[data-stop]')?.dataset.stop ?? null,
          footer: el.closest('[data-foot]') !== null,
        };
      });
      if (!focused) break;
      order.push(focused.name);
      if (focused.block) {
        // The camera goes to the copy that has the focus, so it's never on text that isn't shown.
        await expect(page.locator(`section[data-stop="${focused.block}"]`)).toHaveCSS(
          'opacity',
          '1',
        );
      }
      if (focused.footer) {
        await expect(page.locator('[data-foot]')).toHaveCSS('opacity', '1');
      }
      if (focused.name === 'Source code') break;
    }
    expect(order.slice(0, 6)).toEqual([
      'Skip to the actions',
      'ERP System',
      'Sweden',
      'Language',
      'Log in',
      'Create your company',
    ]);
    expect(order.slice(6, 18)).toEqual([
      'Lobby',
      'Dashboard and reports',
      'Tasks and projects',
      'Customers',
      'Quotes and invoices',
      'Expenses',
      'Calendar',
      'Staff and leave',
      'Two countries',
      'Languages',
      'Security',
      'Your office',
    ]);
    expect(order.slice(18)).toEqual([
      'Create your company',
      'Try the demo',
      'Sweden',
      'Create your company',
      'Try the demo',
      'Log in',
      'Privacy',
      'Imprint',
      'Terms',
      'Source code',
    ]);
  });

  test('swaps every screen in the world when the country changes', async ({ page }) => {
    await page.goto('/#invoices');
    await worldReady(page);
    const screens = page.locator('[data-screens] .screen-slot');
    await expect(screens).toHaveCount(9);
    await expect(page.locator('[data-screens]')).toContainText('F-2026-0048');
    await chooseCountryInBar(page, 'Germany');
    await expect(page.locator('[data-screens]')).toContainText('RE-2026-0048');
    for (const slot of await screens.all()) {
      await expect(slot).not.toContainText('Nordvik');
    }
    await expect(page.locator('[data-facts] dd').first()).toHaveText('19% · 7%');
  });
});

test.describe('the website with reduced motion', () => {
  test.use({ viewport: desktop, reducedMotion: 'reduce' });

  test('gives the calm version, with nothing animating', async ({ page }) => {
    await countFrames(page);
    await page.goto('/');
    await expect(html(page)).not.toHaveClass(/\bworld\b/);
    await factsReady(page);
    await settled(page);
    await page.locator('.peak-switch').getByRole('radio', { name: 'Germany' }).click();
    await expect(page.locator('[data-facts] dd').first()).toHaveText('19% · 7%');
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    await settled(page);
  });
});

test.describe('the website on a phone', () => {
  test.use({ viewport: phone });

  test('names the product, keeps Log in, language and country in a menu, and hides the lift panel', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(floors(page)).toBeHidden();
    await expect(page.locator('.wordmark')).toHaveText('ERP System');
    await expect(page.locator('.wordmark__name')).toBeVisible();
    const logIn = page.locator('.bar').getByRole('link', { name: 'Log in' });
    const menu = page.getByRole('button', { name: 'Menu' });
    await expect(page.getByRole('combobox', { name: 'Language' })).toBeHidden();
    await expect(logIn).toBeHidden();
    await menu.click();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.bar').getByRole('radio', { name: 'Sweden' })).toBeFocused();
    await expect(page.getByRole('combobox', { name: 'Language' })).toBeVisible();
    await expect(logIn).toBeVisible();
    await expect(logIn).toHaveAttribute('href', '/login');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(menu).toBeFocused();
  });
});

test.describe('the header, from 360 pixels up', () => {
  test('fits whole, with the name clear of the controls, in every language', async ({ page }) => {
    for (const language of ['en', 'sv', 'de', 'ar']) {
      await page.setViewportSize({ width: 1024, height: 800 });
      await page.goto(`/?lang=${language}`);
      await expect(html(page)).toHaveAttribute('lang', language);
      for (const width of [360, 390, 420, 768, 834, 1024]) {
        await page.setViewportSize({ width, height: 800 });
        const problems = await page.evaluate(() => {
          const found: string[] = [];
          const shown = [...document.querySelectorAll<HTMLElement>('.bar :is(a, button, select)')]
            .filter((el) => el.getBoundingClientRect().width > 2)
            .filter((el) => getComputedStyle(el).visibility === 'visible')
            .filter((el) => !el.closest('.bar__tools:not(.is-open)') || innerWidth > 832);
          for (const el of shown) {
            const box = el.getBoundingClientRect();
            if (box.left < 8 || box.right > innerWidth - 8)
              found.push(`${el.textContent} is cut off`);
          }
          const name = document.querySelector('.wordmark__name')?.getBoundingClientRect();
          if (!name || name.width < 2) found.push('the name is hidden');
          else {
            for (const el of shown.filter((el) => !el.closest('.wordmark'))) {
              const box = el.getBoundingClientRect();
              if (box.left < name.right + 8 && box.right > name.left - 8)
                found.push(`${el.textContent?.trim() || el.ariaLabel} crowds the name`);
            }
          }
          return found;
        });
        expect(problems, `${language} at ${width}`).toEqual([]);
      }
    }
  });
});
