import path from 'node:path';
import { LEGACY_PROFILE_FOLDER } from '@nova/shared';

export interface ProfilePort {
  /** True when the process was started with `--user-data-dir=...` (tests and portable setups): that choice always wins. */
  readonly hasUserDataSwitch: () => boolean;
  readonly appData: () => string;
  readonly setUserData: (folder: string) => void;
}

/**
 * RAAG rebrand safety: Electron names the profile folder after the product name. Every install made before the rename keeps its
 * library, settings and caches in `<appData>/Nova Player`; a renamed app would otherwise look in `<appData>/RAAG Player`, find
 * nothing and start empty. So the profile stays where it always was. Returns the folder it pinned, or undefined when it did nothing.
 * Must run before anything reads `userData` (the single-instance lock, the database path).
 */
export function pinLegacyProfile(port: ProfilePort): string | undefined {
  if (port.hasUserDataSwitch()) return undefined;
  const folder = path.join(port.appData(), LEGACY_PROFILE_FOLDER);
  port.setUserData(folder);
  return folder;
}
