import { type Browser, chromium, type Locator, type Page } from 'playwright-core';
import type { FormDriver } from './run.ts';

/** Captcha widgets and challenge frames the robot never tries to solve. */
const CAPTCHA = [
  'iframe[src*="recaptcha"]',
  'iframe[src*="hcaptcha"]',
  'iframe[src*="challenges.cloudflare.com"]',
  'iframe[src*="captcha"]',
  '.g-recaptcha',
  '.h-captcha',
  '.cf-turnstile',
  '.frc-captcha',
].join(', ');

/**
 * Requests that mean a page wants a captcha or a bot challenge. The robot blocks the hosts that serve them, so the
 * widget itself never appears: the request is the sign.
 */
const CAPTCHA_REQUEST =
  /recaptcha|hcaptcha|turnstile|captcha|challenges\.cloudflare\.com|arkoselabs|funcaptcha|geetest|prosopo/i;

/** Whether a request URL belongs to a captcha or bot challenge service. */
export function captchaRequest(url: URL): boolean {
  return CAPTCHA_REQUEST.test(`${url.hostname}${url.pathname}`);
}

export interface BrowserRun {
  driver: FormDriver;
  /** Hosts the page tried to load from but the recipe does not allow, such as analytics and session recorders. */
  blocked: Set<string>;
}

/** Whether a host is one of the recipe's hosts or a subdomain of one. */
export function hostAllowed(host: string, hosts: readonly string[]): boolean {
  const name = host.toLowerCase();
  return hosts.some((allowed) => name === allowed || name.endsWith(`.${allowed}`));
}

/**
 * Opens a fresh browser for one submission and closes it afterwards. Nothing is kept between submissions: no cookies,
 * no storage, no cache. Requests to any host the recipe does not name are blocked, so third-party analytics and
 * session recorders on the broker's page never see what the robot types.
 */
export async function withBrowser<T>(
  hosts: readonly string[],
  locale: string,
  timeoutMs: number,
  run: (session: BrowserRun) => Promise<T>,
): Promise<T> {
  const browser: Browser = await chromium.launch({
    headless: true,
    // The container is the sandbox: no privileges, no database, no secrets but its own token.
    chromiumSandbox: false,
    args: ['--disable-dev-shm-usage'],
  });
  try {
    const context = await browser.newContext({
      locale,
      viewport: { width: 1280, height: 900 },
      serviceWorkers: 'block',
      acceptDownloads: false,
    });
    const blocked = new Set<string>();
    const challenge = { seen: false };
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (captchaRequest(url)) challenge.seen = true;
      if ((url.protocol === 'https:' || url.protocol === 'http:') && !hostAllowed(url.hostname, hosts)) {
        blocked.add(url.hostname);
        await route.abort('blockedbyclient');
        return;
      }
      await route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(Math.min(15_000, timeoutMs));
    page.setDefaultNavigationTimeout(Math.min(30_000, timeoutMs));
    return await run({ driver: playwrightDriver(page, challenge), blocked });
  } finally {
    await browser.close();
  }
}

/** The robot's driver for one page; exported for recipe checks that want to look at the page as well. */
export function playwrightDriver(page: Page, challenge: { seen: boolean } = { seen: false }): FormDriver {
  const one = (selector: string): Locator => page.locator(selector).first();
  return {
    async open(url) {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
    },
    async hasCaptcha() {
      return challenge.seen || (await page.locator(CAPTCHA).count()) > 0;
    },
    async fill(selector, value) {
      const field = one(selector);
      await field.scrollIntoViewIfNeeded();
      await field.fill(value);
    },
    async check(selector) {
      const box = one(selector);
      // Styled checkboxes often hide the input behind their label or a drawn box: try a normal click, then a forced one,
      // then set the state the way a click would, with the events the page listens to. Whatever worked must stick.
      const ticked = await box
        .check({ timeout: 5_000 })
        .then(() => true)
        .catch(() =>
          box
            .check({ force: true, timeout: 5_000 })
            .then(() => true)
            .catch(() => false),
        );
      if (!ticked) {
        await box.evaluate((element) => {
          // Runs in the page; typed by shape, since this package compiles without the DOM library.
          const input = element as unknown as { checked: boolean; dispatchEvent(event: Event): boolean };
          input.checked = true;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        });
      }
      if (!(await box.isChecked())) throw new Error(`checkbox ${selector} stays unticked`);
    },
    async select(selector, option) {
      const field = one(selector);
      await field.selectOption({ label: option }).catch(() => field.selectOption(option));
    },
    async click(selector) {
      await one(selector).click();
    },
    async submit(selector, responsePart) {
      const answer = responsePart
        ? page
            .waitForResponse(
              (response) => response.url().includes(responsePart) && response.request().method() !== 'GET',
              {
                timeout: 30_000,
              },
            )
            .catch(() => null)
        : Promise.resolve(null);
      await one(selector).click();
      const response = await answer;
      await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
      return { status: response ? response.status() : null };
    },
    async visibleText() {
      // biome-ignore lint/performance/useDomNodeTextContent: Playwright's innerText is the rendered text a person sees.
      return page.locator('body').innerText();
    },
  };
}
