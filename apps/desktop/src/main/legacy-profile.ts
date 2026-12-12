import fs from 'node:fs';
import path from 'node:path';
import { LEGACY_DB_FILE, LEGACY_PROFILE_FOLDER, PRODUCT_NAME } from '@raag/shared';

export interface ProfilePort {
  /** True when the process was started with `--user-data-dir=...` (tests and portable setups): that choice always wins. */
  readonly hasUserDataSwitch: () => boolean;
  readonly appData: () => string;
  readonly setUserData: (folder: string) => void;
  readonly log?: (message: string, error?: unknown) => void;
}

export type ProfileOutcome = 'switch' | 'current' | 'fresh' | 'migrated' | 'kept-legacy';

/** Chromium caches are rebuilt by themselves; leaving them out keeps the one-time copy small and quick. */
const SKIP = new Set(['Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'GrShaderCache', 'ShaderCache', 'SingletonLock', 'SingletonCookie', 'SingletonSocket', 'lockfile']);

/**
 * v0.25.0 rename safety. Before it, the profile (library database, settings, caches) lived in `<appData>/Nova Player`; the app is
 * now `RAAG Player` all the way down. On the first start of a renamed app the old folder is COPIED to `<appData>/RAAG Player`
 * (nothing is moved or deleted: the old folder stays as a backup the user may remove), the database is renamed `nova.db` ->
 * `raag.db` inside the copy, and the app uses the new folder. If the copy fails for any reason the half-made folder is removed
 * and the app keeps using the old one, so a user can never end up with an empty library. Runs before anything reads `userData`.
 */
export function migrateLegacyProfile(port: ProfilePort): ProfileOutcome {
  if (port.hasUserDataSwitch()) return 'switch';
  const log = port.log ?? (() => undefined);
  const next = path.join(port.appData(), PRODUCT_NAME);
  const old = path.join(port.appData(), LEGACY_PROFILE_FOLDER);
  // The folder is always named explicitly, so it is "RAAG Player" however the app's own name is derived (packaged or not).
  if (fs.existsSync(next)) {
    port.setUserData(next);
    return 'current';
  }
  if (!fs.existsSync(old)) {
    port.setUserData(next);
    return 'fresh';
  }
  const staging = `${next}.migrating`;
  try {
    fs.rmSync(staging, { recursive: true, force: true });
    fs.cpSync(old, staging, { recursive: true, filter: (source) => !SKIP.has(path.basename(source)) });
    ensureDatabaseName(path.join(staging, 'library'));
    fs.renameSync(staging, next);
    port.setUserData(next);
    return 'migrated';
  } catch (error) {
    log('[raag] could not copy the old profile; keeping it in place:', error);
    try {
      fs.rmSync(staging, { recursive: true, force: true });
    } catch {
      /* nothing more to do */
    }
    port.setUserData(old);
    return 'kept-legacy';
  }
}

/** Makes the library folder hold `raag.db` (renaming a `nova.db` and its -wal/-shm files if that is all there is). Returns the database path. */
export function ensureDatabaseName(libraryDir: string, database = 'raag.db'): string {
  const target = path.join(libraryDir, database);
  const legacy = path.join(libraryDir, LEGACY_DB_FILE);
  if (!fs.existsSync(target) && fs.existsSync(legacy)) {
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(legacy + suffix)) fs.renameSync(legacy + suffix, target + suffix);
    }
  }
  return target;
}
