import { useState } from 'react';
import { EQ_BAND_LABELS, EQ_MAX_DB, EQ_MIN_DB, EQ_PRESETS, matchPreset, preampFor } from '../audio/eq-presets.js';
import { EQ_CUSTOM_LIMIT } from '../prefs/prefs-store.js';
import { Icon } from '../theme/Icon.js';
import { EqCurve } from './EqCurve.js';
import { usePrefs, useServices } from './services.js';

/**
 * The equalizer: on/off, the live response curve, presets (built in and your own), and ten band sliders. Shown in Settings and in
 * the player bar's popover, so both always agree (one store). Everything is live: moving a slider changes the sound and the curve at once.
 */
export function EqualizerPanel({ testIdPrefix = 'eq' }: { testIdPrefix?: string }) {
  const { prefs } = useServices();
  const enabled = usePrefs((s) => s.eqEnabled);
  const gains = usePrefs((s) => s.eqGains);
  const custom = usePrefs((s) => s.eqCustom);
  const preset = matchPreset(gains);
  const customMatch = custom.find((item) => item.gains.length === gains.length && item.gains.every((g, i) => g === gains[i]));
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const headroom = -20 * Math.log10(preampFor(gains));
  const flat = preset === 'flat';
  const save = (): void => {
    if (prefs.getState().saveEqPreset(name)) {
      setNaming(false);
      setName('');
    }
  };
  return (
    <div className="nx-eqpanel" data-testid={`${testIdPrefix}-panel`}>
      <div className="nx-eq-head">
        <span className="nx-muted">{headroom > 0 ? `Boosts are balanced automatically (−${headroom.toFixed(1)} dB headroom) so loud songs never distort.` : 'Boosts are balanced automatically so loud songs never distort.'}</span>
        <button type="button" role="switch" aria-checked={enabled} aria-label="Equalizer" className="nx-switch" data-testid={`${testIdPrefix}-switch`} onClick={() => prefs.getState().setEqEnabled(!enabled)} />
      </div>
      <EqCurve gains={gains} enabled={enabled} />
      <div className="nx-chips" role="group" aria-label="Equalizer presets">
        {EQ_PRESETS.map((item) => (
          <button key={item.id} type="button" className="nx-pill" aria-pressed={preset === item.id && customMatch === undefined} onClick={() => { prefs.getState().setEqGains(item.gains); prefs.getState().setEqEnabled(item.id !== 'flat' || enabled); }}>{item.label}</button>
        ))}
        {custom.map((item) => (
          <span key={item.id} className="nx-pill nx-pill--mine" aria-pressed={customMatch?.id === item.id}>
            <button type="button" className="nx-pill-main" data-testid={`${testIdPrefix}-mine`} onClick={() => { prefs.getState().setEqGains(item.gains); prefs.getState().setEqEnabled(true); }}>{item.name}</button>
            <button type="button" className="nx-pill-x" aria-label={`Delete preset ${item.name}`} onClick={() => prefs.getState().deleteEqPreset(item.id)}><Icon name="close" size={12} /></button>
          </span>
        ))}
        {preset === 'custom' && customMatch === undefined && <span className="nx-pill" aria-pressed="true">Custom</span>}
      </div>
      <div className="nx-eq" role="group" aria-label="Equalizer bands" style={{ opacity: enabled ? 1 : 0.5 }}>
        {EQ_BAND_LABELS.map((label, index) => (
          <div key={label} className="nx-eq-band">
            <output>{(gains[index] as number) > 0 ? '+' : ''}{gains[index]}</output>
            <input type="range" min={EQ_MIN_DB} max={EQ_MAX_DB} step={0.5} value={gains[index] as number} aria-label={`${label} Hz`} data-testid={`${testIdPrefix}-band-${index}`} onChange={(event) => { prefs.getState().setEqBand(index, Number(event.currentTarget.value)); prefs.getState().setEqEnabled(true); }} onDoubleClick={() => prefs.getState().setEqBand(index, 0)} />
            <span>{label}</span>
          </div>
        ))}
      </div>
      <div className="nx-eq-foot">
        <button type="button" className="nx-btn nx-btn--small" disabled={flat} data-testid={`${testIdPrefix}-reset`} onClick={() => prefs.getState().setEqGains(EQ_PRESETS[0]?.gains ?? gains)}>Reset to flat</button>
        {naming ? (
          <form className="nx-eq-save" onSubmit={(event) => { event.preventDefault(); save(); }}>
            <input className="nx-input" autoFocus maxLength={24} placeholder="Preset name" aria-label="Preset name" value={name} data-testid={`${testIdPrefix}-name`} onChange={(event) => setName(event.currentTarget.value)} />
            <button type="submit" className="nx-btn nx-btn--small nx-btn--primary" disabled={name.trim() === ''} data-testid={`${testIdPrefix}-save-confirm`}>Save</button>
            <button type="button" className="nx-btn nx-btn--small" onClick={() => { setNaming(false); setName(''); }}>Cancel</button>
          </form>
        ) : (
          <button type="button" className="nx-btn nx-btn--small" disabled={custom.length >= EQ_CUSTOM_LIMIT || (preset !== 'custom') || customMatch !== undefined} title={custom.length >= EQ_CUSTOM_LIMIT ? 'You can keep 12 presets' : 'Save these sliders as a preset'} data-testid={`${testIdPrefix}-save`} onClick={() => setNaming(true)}>Save as preset…</button>
        )}
        <span className="nx-faint nx-eq-tip">Double-click a slider to zero it.</span>
      </div>
    </div>
  );
}
