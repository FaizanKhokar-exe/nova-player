import { useMemo } from 'react';
import { EQ_MAX_DB, EQ_MIN_DB, EQ_BANDS } from '../audio/eq-presets.js';
import { eqResponseDb, logFrequencies } from '../audio/eq-curve.js';

const W = 600;
const H = 150;
const POINTS = 72;
const LOW = 20;
const HIGH = 20_000;
const xOf = (hz: number): number => (Math.log(hz / LOW) / Math.log(HIGH / LOW)) * W;
const yOf = (db: number): number => H / 2 - (db / EQ_MAX_DB) * (H / 2 - 8);

/** The equaliser's real frequency response, drawn live as the sliders move (computed from the same filters the audio uses). */
export function EqCurve({ gains, enabled }: { gains: readonly number[]; enabled: boolean }) {
  const { line, area } = useMemo(() => {
    const frequencies = logFrequencies(POINTS, LOW, HIGH);
    const response = eqResponseDb(gains, frequencies);
    const points = response.map((db, index) => `${xOf(frequencies[index] as number).toFixed(1)},${yOf(Math.max(EQ_MIN_DB * 1.2, Math.min(EQ_MAX_DB * 1.2, db))).toFixed(1)}`);
    return { line: `M${points.join(' L')}`, area: `M0,${H / 2} L${points.join(' L')} L${W},${H / 2} Z` };
  }, [gains]);
  return (
    <svg className="nx-eq-curve" data-enabled={enabled ? 'true' : 'false'} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Equalizer curve" data-testid="eq-curve">
      <defs>
        <linearGradient id="nx-eq-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--accent-primary)" stopOpacity="0.55" />
          <stop offset="1" stopColor="var(--accent-shade)" stopOpacity="0.05" />
        </linearGradient>
      </defs>
      {[-12, -6, 0, 6, 12].map((db) => <line key={db} x1="0" x2={W} y1={yOf(db)} y2={yOf(db)} className={db === 0 ? 'nx-eq-zero' : 'nx-eq-grid'} />)}
      {EQ_BANDS.map((hz) => <line key={hz} x1={xOf(hz)} x2={xOf(hz)} y1="0" y2={H} className="nx-eq-grid" />)}
      <path d={area} fill="url(#nx-eq-fill)" />
      <path d={line} className="nx-eq-line" fill="none" />
    </svg>
  );
}
