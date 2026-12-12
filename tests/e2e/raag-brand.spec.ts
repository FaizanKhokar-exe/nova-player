import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { launchApp } from './helpers.js';

/**
 * RAAG in the real Electron app: the name people see, the about page, the once-per-version intro, and - the part that must never
 * break - the one-time copy of an old "Nova Player" profile into "RAAG Player", so existing libraries survive the rename.
 * What a container cannot show: the Windows installer, the taskbar icon, how the animation feels on a real screen.
 */
let sandbox: string;
test.beforeEach(() => {
  sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'raag-e2e-')));
});
test.afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

test('the window and sidebar say RAAG', async () => {
  const { app, window } = await launchApp({ userDataDir: path.join(sandbox, 'ud') });
  expect(await window.title()).toBe('RAAG Player');
  await expect(window.getByTestId('sidebar')).toContainText('RAAG');
  await expect(window.getByTestId('sidebar')).not.toContainText('Nova');
  await app.close();
});

test('a fresh install keeps its profile in the "RAAG Player" folder', async () => {
  const config = path.join(sandbox, 'config');
  fs.mkdirSync(config);
  const { app } = await launchApp({ env: { XDG_CONFIG_HOME: config, APPDATA: config } });
  const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'));
  expect(path.basename(userData)).toBe('RAAG Player');
  expect(userData.startsWith(config)).toBe(true);
  await app.close();
});

test('an old "Nova Player" profile is copied once into "RAAG Player" (the old folder stays as a backup)', async () => {
  const config = path.join(sandbox, 'config');
  const old = path.join(config, 'Nova Player');
  fs.mkdirSync(old, { recursive: true });
  fs.writeFileSync(path.join(old, 'marker.txt'), 'from the old app');
  const { app } = await launchApp({ env: { XDG_CONFIG_HOME: config, APPDATA: config } });
  const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'));
  expect(path.basename(userData)).toBe('RAAG Player');
  expect(fs.readFileSync(path.join(userData, 'marker.txt'), 'utf8')).toBe('from the old app');
  expect(fs.existsSync(path.join(old, 'marker.txt'))).toBe(true);
  await app.close();
});

test('About shows the brand, the line, the version and the philosophy; settings are untouched', async () => {
  const { app, window } = await launchApp({ userDataDir: path.join(sandbox, 'ud') });
  await window.getByTestId('nav-settings').click();
  await window.getByTestId('settings-tab-about').click();
  const about = window.getByTestId('about');
  await expect(about).toContainText('RAAG Player');
  await expect(about).toContainText('Feel every shade of sound.');
  await expect(about).toContainText('more than sound');
  await expect(window.getByTestId('about-version')).toContainText(/Version \d+\.\d+\.\d+/);
  await app.close();
});

test('the emblem takes the theme: it changes colour with the accent, like the rest of the interface', async () => {
  const { app, window } = await launchApp({ userDataDir: path.join(sandbox, 'ud') });
  const mid = window.locator('[data-testid="sidebar"] .raag-emblem stop').nth(1);
  const read = async () => ({ stop: await mid.evaluate((el) => getComputedStyle(el).stopColor), accent: await window.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent-primary-rgb').trim()) });
  const follows = async (): Promise<boolean> => {
    const { stop, accent } = await read();
    return stop === `rgb(${accent.split(',').map((n) => n.trim()).join(', ')})`;
  };
  await window.getByTestId('nav-settings').click();
  await window.getByRole('button', { name: /Champagne/i }).first().click();
  await expect.poll(follows).toBe(true);
  const before = (await read()).stop;
  await window.getByRole('button', { name: /Rose/i }).first().click();
  await expect.poll(async () => (await read()).stop).not.toBe(before);
  await expect.poll(follows).toBe(true);
  await app.close();
});

test.describe('the intro', () => {
  test('plays on the first launch of a version, is skippable by a click, and does not play again for the same version', async () => {
    const userData = path.join(sandbox, 'ud');
    const first = await launchApp({ userDataDir: userData, intro: true });
    const intro = first.window.getByTestId('raag-intro');
    await expect(intro).toBeVisible();
    await expect(intro).toContainText('Feel every shade of sound.');
    await first.window.waitForTimeout(1500);
    if (process.env.RAAG_SHOTS) await first.window.screenshot({ path: path.join(process.env.RAAG_SHOTS, 'intro-1500ms.png') });
    await first.window.waitForTimeout(1700);
    if (process.env.RAAG_SHOTS) await first.window.screenshot({ path: path.join(process.env.RAAG_SHOTS, 'intro-3200ms.png') });
    await intro.click();
    await expect(intro).toBeHidden();
    await first.app.close();
    const second = await launchApp({ userDataDir: userData, intro: true });
    await second.window.waitForTimeout(1200);
    await expect(second.window.getByTestId('raag-intro')).toHaveCount(0);
    // ... but About can replay it, and any key ends it without also acting as a player shortcut.
    await second.window.getByTestId('nav-settings').click();
    await second.window.getByTestId('settings-tab-about').click();
    await second.window.getByTestId('replay-intro').click();
    await expect(second.window.getByTestId('raag-intro')).toBeVisible();
    await second.window.keyboard.press('Space');
    await expect(second.window.getByTestId('raag-intro')).toBeHidden();
    await second.app.close();
  });

  test('it ends by itself, and with Reduce motion on the finished picture shows without any drawing animation', async () => {
    const { app, window } = await launchApp({ userDataDir: path.join(sandbox, 'ud'), intro: true });
    await expect(window.getByTestId('raag-intro')).toBeVisible();
    await expect(window.getByTestId('raag-intro')).toBeHidden({ timeout: 9000 });
    await window.getByTestId('nav-settings').click();
    await window.getByTestId('settings-tab-about').click();
    await window.evaluate(() => document.documentElement.setAttribute('data-reduce-motion', 'true'));
    await window.getByTestId('replay-intro').click();
    const tagline = window.locator('.raag-intro-tagline');
    await expect(tagline).toBeVisible();
    expect(await tagline.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    await app.close();
  });
});
