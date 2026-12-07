import { describe, expect, it } from 'vitest';
import { appRobotsRules, hostRedirect } from '../src/lib/hosts.ts';

const site = 'https://tarnblau.example';
const app = 'https://app.tarnblau.example';
const at = (pathname: string, search = '') => ({ pathname, search });

describe('one host for website and app', () => {
  const origins = { site };

  it('leaves the website and the app alone', () => {
    for (const path of ['/de', '/de/datenbroker', '/de/anfragen', '/en/requests/abc', '/de/anmelden', '/']) {
      expect(hostRedirect(at(path), 'tarnblau.example', origins), path).toBeNull();
    }
  });

  it('moves the old /app addresses to their new paths', () => {
    expect(hostRedirect(at('/de/app'), 'tarnblau.example', origins)).toBe(`${site}/de/uebersicht`);
    expect(hostRedirect(at('/en/app/onboarding'), 'tarnblau.example', origins)).toBe(`${site}/en/setup`);
    expect(hostRedirect(at('/de/app/einrichtung'), 'tarnblau.example', origins)).toBe(`${site}/de/einrichtung`);
    expect(hostRedirect(at('/de/app/anfragen/7', '?tab=x'), 'tarnblau.example', origins)).toBe(
      `${site}/de/anfragen/7?tab=x`,
    );
  });

  it('treats an app origin on the same host as no app host', () => {
    expect(hostRedirect(at('/de/anfragen'), 'tarnblau.example', { site, app: `${site}/` })).toBeNull();
  });
});

describe('own host for the app', () => {
  const origins = { site, app };

  it('sends the app and its sign-in from the website to the app host', () => {
    expect(hostRedirect(at('/de/anfragen'), 'tarnblau.example', origins)).toBe(`${app}/de/anfragen`);
    expect(hostRedirect(at('/de/anmelden', '?next=1'), 'tarnblau.example', origins)).toBe(`${app}/de/anmelden?next=1`);
    expect(hostRedirect(at('/en/requests/abc'), 'www.tarnblau.example', origins)).toBe(`${app}/en/requests/abc`);
    expect(hostRedirect(at('/de/app/daten'), 'tarnblau.example', origins)).toBe(`${app}/de/daten`);
  });

  it('keeps the website, including pages whose names start like app pages, on its host', () => {
    for (const path of ['/de', '/de/datenbroker', '/de/datenbroker/acxiom', '/en/data-brokers', '/de/datenschutz']) {
      expect(hostRedirect(at(path), 'tarnblau.example', origins), path).toBeNull();
    }
  });

  it('opens the overview for the bare locale on the app host', () => {
    expect(hostRedirect(at('/de'), 'app.tarnblau.example', origins)).toBe(`${app}/de/uebersicht`);
    expect(hostRedirect(at('/en'), 'APP.tarnblau.example', origins)).toBe(`${app}/en/overview`);
  });

  it('serves the app on the app host and sends website pages back', () => {
    for (const path of ['/de/uebersicht', '/de/anfragen/1', '/de/einstellungen', '/en/setup', '/de/registrieren']) {
      expect(hostRedirect(at(path), 'app.tarnblau.example', origins), path).toBeNull();
    }
    expect(hostRedirect(at('/de/datenschutz'), 'app.tarnblau.example', origins)).toBe(`${site}/de/datenschutz`);
    expect(hostRedirect(at('/de/app/einstellungen'), 'app.tarnblau.example', origins)).toBe(`${app}/de/einstellungen`);
  });

  it('leaves paths without a locale to locale detection', () => {
    expect(hostRedirect(at('/'), 'app.tarnblau.example', origins)).toBeNull();
  });
});

describe('robots.txt', () => {
  it('names the app pages exactly, so the broker directory stays open to crawlers', () => {
    const rules = appRobotsRules();
    expect(rules).toContain('/de/daten$');
    expect(rules).toContain('/en/data$');
    expect(rules).toContain('/de/anfragen/');
    expect(rules.some((rule) => '/de/datenbroker'.startsWith(rule))).toBe(false);
  });
});
