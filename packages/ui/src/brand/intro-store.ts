import { createStore, type StoreApi } from 'zustand/vanilla';

/**
 * The RAAG intro (a short motion piece) plays once for each version of the app: on a new install and on the first launch after an
 * update. The last version it was shown for is remembered in this window's own storage (guarded: storage can be blocked, and then the
 * intro simply does not play); nothing is sent anywhere. The Settings -> About page can replay it at any time.
 */
export interface IntroState {
  readonly visible: boolean;
}
export interface IntroActions {
  /** Called when the app's version is known: plays the intro if it has not been shown for this version yet. */
  consider(version: string): void;
  replay(): void;
  dismiss(): void;
}
export type IntroStoreApi = StoreApi<IntroState & IntroActions>;

export const INTRO_KEY = 'raag.intro.v1';
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/** True when the page was opened with `?intro=off` (the automated tests do; see electron-shell.ts). */
export function introDisabledByPage(search: string | undefined = typeof location === 'undefined' ? undefined : location.search): boolean {
  try {
    return search !== undefined && new URLSearchParams(search).get('intro') === 'off';
  } catch {
    return false;
  }
}

export function createIntroStore(options: { storage?: StorageLike | undefined; disabled?: boolean } = {}): IntroStoreApi {
  const storage = 'storage' in options ? options.storage : defaultStorage();
  const disabled = options.disabled ?? introDisabledByPage();
  return createStore<IntroState & IntroActions>((set) => ({
    visible: false,
    consider(version) {
      if (disabled || version === '' || storage === undefined) return;
      try {
        if (storage.getItem(INTRO_KEY) === version) return;
        storage.setItem(INTRO_KEY, version); // remembered before it plays, so a crash during the intro cannot make it loop
      } catch {
        return;
      }
      set({ visible: true });
    },
    replay: () => set({ visible: true }),
    dismiss: () => set({ visible: false }),
  }));
}
