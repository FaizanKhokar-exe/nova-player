import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RAAG rebrand guard: nothing a person can read may say "Nova" any more. Comments (history) may; the deliberate code uses are the
 * pre-0.25.0 names the one-time migration reads (`LEGACY_PROFILE_FOLDER`, `LEGACY_DB_FILE`, the old storage keys) and the tests of that migration.
 */
const root = path.resolve(__dirname, '../../../..');
const skip = new Set(['node_modules', 'out', 'dist', 'dist-ts', 'dist-installer', 'test-results']);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|html)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe('no user-facing "Nova" is left', () => {
  const files = [...walk(path.join(root, 'packages')), ...walk(path.join(root, 'apps/desktop/src')), ...walk(path.join(root, 'tests'))];
  it('has files to check', () => expect(files.length).toBeGreaterThan(50));
  it('only comments, the legacy constants and the tests that guard the migration mention it', () => {
    const offenders: string[] = [];
    for (const file of files) {
      if (file.endsWith('brand-guard.test.ts')) continue;
      fs.readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
        const t = line.trim();
        const allowed = t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') || /LEGACY_(PROFILE_FOLDER|DB_FILE)\s*=|LEGACY_KEY\s*=/.test(line) || /'nova\.(prefs|theme)\.v1'/.test(line) || ((file.endsWith('legacy-profile.test.ts') || file.endsWith('raag-brand.spec.ts') || file.endsWith('prefs-store.test.ts') || file.endsWith('theme-store.test.tsx')) && /Nova|nova/.test(line));
        if (/\bNova\b|NovaPlayer\//.test(line) && !allowed) offenders.push(`${path.relative(root, file)}:${index + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });
  it('the shipped page title and package metadata say RAAG', () => {
    expect(fs.readFileSync(path.join(root, 'apps/desktop/src/renderer/index.html'), 'utf8')).toContain('<title>RAAG Player</title>');
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'apps/desktop/package.json'), 'utf8')) as { productName: string };
    expect(pkg.productName).toBe('RAAG Player');
  });
});

describe('the two copies of the brand names agree', () => {
  const constants = (file: string): Record<string, string> =>
    Object.fromEntries([...fs.readFileSync(path.join(root, file), 'utf8').matchAll(/export const (\w+)\s*=\s*'([^']*)'/g)].map((m) => [m[1], m[2]]));
  it('main process (@raag/shared) and UI say the same', () => {
    const shared = constants('packages/shared/src/brand.ts');
    const ui = constants('packages/ui/src/brand/brand.ts');
    for (const name of ['BRAND_NAME', 'PRODUCT_NAME', 'TAGLINE', 'ABOUT_TEXT']) {
      expect(ui[name], name).toBeDefined();
      expect(ui[name], name).toBe(shared[name]);
    }
  });
});
