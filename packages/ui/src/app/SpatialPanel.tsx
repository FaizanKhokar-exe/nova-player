import { SPATIAL_PRESETS, SPATIAL_SECONDS_RANGE } from '../audio/spatial.js';
import { usePrefs, useServices } from './services.js';

/** 8D audio: the song circles around your head, live, on whatever is playing. Made for headphones and earbuds. Every control is realtime. */
export function SpatialPanel({ testIdPrefix = 'spatial' }: { testIdPrefix?: string }) {
  const { prefs } = useServices();
  const spatial = usePrefs((s) => s.spatial);
  const active = SPATIAL_PRESETS.find((item) => item.secondsPerTurn === spatial.secondsPerTurn && item.width === spatial.width && item.room === spatial.room)?.id;
  return (
    <div className="nx-spatial" data-testid={`${testIdPrefix}-panel`}>
      <div className="nx-eq-head">
        <span className="nx-muted">The song circles around your head, live. Use headphones or earbuds: on speakers it just sounds odd.</span>
        <button type="button" role="switch" aria-checked={spatial.enabled} aria-label="8D audio" className="nx-switch" data-testid={`${testIdPrefix}-switch`} onClick={() => prefs.getState().setSpatial({ enabled: !spatial.enabled })} />
      </div>
      <div className="nx-orbit" data-on={spatial.enabled ? 'true' : 'false'} data-direction={spatial.direction} style={{ ['--orbit-seconds' as string]: `${spatial.secondsPerTurn}s`, ['--orbit-width' as string]: String(0.35 + 0.65 * spatial.width) }} aria-hidden="true">
        <div className="nx-orbit-ring"><div className="nx-orbit-head" /><div className="nx-orbit-dot" /></div>
        <span className="nx-orbit-l">L</span><span className="nx-orbit-r">R</span>
      </div>
      <div className="nx-chips" role="group" aria-label="8D styles">
        {SPATIAL_PRESETS.map((item) => (
          <button key={item.id} type="button" className="nx-pill" aria-pressed={active === item.id} onClick={() => prefs.getState().setSpatial({ secondsPerTurn: item.secondsPerTurn, width: item.width, room: item.room, enabled: true })}>{item.label}</button>
        ))}
      </div>
      <div className="nx-spatial-sliders">
        <label className="nx-spatial-row">
          <span>Speed <output>{spatial.secondsPerTurn} s per turn</output></span>
          <input type="range" min={SPATIAL_SECONDS_RANGE.min} max={SPATIAL_SECONDS_RANGE.max} step={0.5} value={spatial.secondsPerTurn} aria-label="Seconds per turn" data-testid={`${testIdPrefix}-speed`} onChange={(event) => prefs.getState().setSpatial({ secondsPerTurn: Number(event.currentTarget.value), enabled: true })} />
        </label>
        <label className="nx-spatial-row">
          <span>Width <output>{Math.round(spatial.width * 100)}%</output></span>
          <input type="range" min={0} max={1} step={0.05} value={spatial.width} aria-label="Width" data-testid={`${testIdPrefix}-width`} onChange={(event) => prefs.getState().setSpatial({ width: Number(event.currentTarget.value) })} />
        </label>
        <label className="nx-spatial-row">
          <span>Room <output>{Math.round(spatial.room * 100)}%</output></span>
          <input type="range" min={0} max={1} step={0.05} value={spatial.room} aria-label="Room" data-testid={`${testIdPrefix}-room`} onChange={(event) => prefs.getState().setSpatial({ room: Number(event.currentTarget.value) })} />
        </label>
      </div>
      <div className="nx-chips" role="group" aria-label="Direction">
        <button type="button" className="nx-pill" aria-pressed={spatial.direction === 'clockwise'} data-testid={`${testIdPrefix}-cw`} onClick={() => prefs.getState().setSpatial({ direction: 'clockwise' })}>Clockwise</button>
        <button type="button" className="nx-pill" aria-pressed={spatial.direction === 'counter'} data-testid={`${testIdPrefix}-ccw`} onClick={() => prefs.getState().setSpatial({ direction: 'counter' })}>Counter-clockwise</button>
      </div>
    </div>
  );
}
