import { describe, expect, it } from 'vitest';
import { createIntroStore, introDisabledByPage, INTRO_KEY } from './intro-store.js';

const memory = () => {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

describe('the RAAG intro plays once per version', () => {
  it('plays on a new install, and not again for the same version', () => {
    const storage = memory();
    const first = createIntroStore({ storage, disabled: false });
    first.getState().consider('0.22.0');
    expect(first.getState().visible).toBe(true);
    expect(storage.data.get(INTRO_KEY)).toBe('0.22.0');
    first.getState().dismiss();
    const second = createIntroStore({ storage, disabled: false }); // the next launch
    second.getState().consider('0.22.0');
    expect(second.getState().visible).toBe(false);
  });
  it('plays again on the first launch after an update', () => {
    const storage = memory();
    storage.data.set(INTRO_KEY, '0.21.1');
    const store = createIntroStore({ storage, disabled: false });
    store.getState().consider('0.22.0');
    expect(store.getState().visible).toBe(true);
  });
  it('does nothing while the version is unknown, when storage is missing or throws, or when the page turns it off', () => {
    const off = createIntroStore({ storage: memory(), disabled: true });
    off.getState().consider('1.0.0');
    expect(off.getState().visible).toBe(false);
    const unknown = createIntroStore({ storage: memory(), disabled: false });
    unknown.getState().consider('');
    expect(unknown.getState().visible).toBe(false);
    const none = createIntroStore({ storage: undefined, disabled: false });
    none.getState().consider('1.0.0');
    expect(none.getState().visible).toBe(false);
    const broken = createIntroStore({ storage: { getItem: () => { throw new Error('blocked'); }, setItem: () => undefined }, disabled: false });
    broken.getState().consider('1.0.0');
    expect(broken.getState().visible).toBe(false);
  });
  it('can be replayed and dismissed at any time', () => {
    const store = createIntroStore({ storage: memory(), disabled: true });
    store.getState().replay();
    expect(store.getState().visible).toBe(true);
    store.getState().dismiss();
    expect(store.getState().visible).toBe(false);
  });
  it('reads ?intro=off from the page address', () => {
    expect(introDisabledByPage('?intro=off')).toBe(true);
    expect(introDisabledByPage('?a=1&intro=off')).toBe(true);
    expect(introDisabledByPage('')).toBe(false);
    expect(introDisabledByPage(undefined)).toBe(false);
  });
});
