import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pinLegacyProfile } from './legacy-profile.js';

describe('the profile stays where Nova Player put it', () => {
  it('pins userData to <appData>/Nova Player, so a renamed app finds the existing library and settings', () => {
    const set: string[] = [];
    const folder = pinLegacyProfile({ hasUserDataSwitch: () => false, appData: () => path.join('C:', 'Users', 'u', 'AppData', 'Roaming'), setUserData: (f) => set.push(f) });
    expect(folder).toBe(path.join('C:', 'Users', 'u', 'AppData', 'Roaming', 'Nova Player'));
    expect(set).toEqual([folder]);
  });
  it('does nothing when the process was started with its own --user-data-dir (tests, portable use)', () => {
    const set: string[] = [];
    expect(pinLegacyProfile({ hasUserDataSwitch: () => true, appData: () => '/x', setUserData: (f) => set.push(f) })).toBeUndefined();
    expect(set).toEqual([]);
  });
});
