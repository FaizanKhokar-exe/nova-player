import { describe, expect, it } from 'vitest';
import { createBeatAnalyzer, logBars } from './beat-detector.js';
import { createAudioEngine, type AnalyserLike, type AudioContextLike, type BiquadLike, type GainLike } from './audio-engine.js';
import { EQ_BANDS, EQ_PRESETS, clampDb, matchPreset, preampFor } from './eq-presets.js';

const frame = (bassLevel: number, binHz = 43): Uint8Array => {
  const bins = new Uint8Array(512);
  for (let i = 0; i < 512; i += 1) bins[i] = i * binHz < 150 ? bassLevel : 20;
  return bins;
};

describe('beat analyzer', () => {
  it('detects kicks above the running average and honours the minimum gap', () => {
    const analyzer = createBeatAnalyzer();
    let now = 0;
    for (let i = 0; i < 60; i += 1) analyzer.analyze(frame(70), 43, (now += 16)); // steady bed
    const kick = analyzer.analyze(frame(220), 43, (now += 16));
    expect(kick.beat).toBe(true);
    expect(kick.pulse).toBeGreaterThan(0.45); // a clear hit pulses clearly...
    expect(kick.pulse).toBeLessThanOrEqual(0.85); // ...but never beyond the cap
    const tooSoon = analyzer.analyze(frame(230), 43, now + 16);
    expect(tooSoon.beat).toBe(false); // inside the minimum gap
    expect(tooSoon.pulse).toBeLessThan(1);
  });
  it('a soft hit gives a softer pulse than a hard one (no identical full-size flash every time)', () => {
    const strengthOf = (kick: number): number => {
      const analyzer = createBeatAnalyzer();
      let now = 0;
      for (let i = 0; i < 60; i += 1) analyzer.analyze(frame(100), 43, (now += 16));
      const out = analyzer.analyze(frame(kick), 43, now + 16);
      return out.beat ? out.pulse : 0;
    };
    const soft = strengthOf(120);
    const hard = strengthOf(250);
    expect(soft).toBeGreaterThan(0);
    expect(hard).toBeGreaterThan(soft);
    expect(soft).toBeLessThan(0.65);
    expect(hard).toBeLessThanOrEqual(0.85);
  });
  it('the pulse lets go slowly (about half a second), so hits blend instead of strobing', () => {
    const analyzer = createBeatAnalyzer();
    let now = 0;
    for (let i = 0; i < 60; i += 1) analyzer.analyze(frame(70), 43, (now += 16));
    const first = analyzer.analyze(frame(220), 43, (now += 16)).pulse;
    let after = analyzer.analyze(frame(70), 43, (now += 16));
    for (let i = 0; i < 12; i += 1) after = analyzer.analyze(frame(70), 43, (now += 16)); // ~200 ms later
    expect(first - after.pulse).toBeLessThan(0.45); // it fades at about 1 / 480 ms, not instantly
    expect(after.pulse).toBeLessThan(first);
  });
  it('reports each hit with its voice (kick) and a kick envelope that falls by time', () => {
    const analyzer = createBeatAnalyzer();
    let now = 0;
    for (let i = 0; i < 60; i += 1) analyzer.analyze(frame(70), 43, (now += 16));
    const kick = analyzer.analyze(frame(220), 43, (now += 16));
    expect(kick.hits.some((hit) => hit.band === 0)).toBe(true);
    expect(kick.kick).toBeGreaterThan(0.35);
    expect(kick.source).toBe('live');
    let later = analyzer.analyze(frame(70), 43, (now += 16));
    for (let i = 0; i < 45; i += 1) later = analyzer.analyze(frame(70), 43, (now += 16)); // about 0.75 s
    expect(later.kick).toBeLessThan(0.05);
    expect(later.hits).toHaveLength(0);
  });
  it('eases by time, not by frame: the same half second of music looks the same at 30 and 120 fps', () => {
    const level = (fps: number): number => {
      const analyzer = createBeatAnalyzer();
      let now = 0;
      for (let i = 0; i < fps; i += 1) analyzer.analyze(frame(0), 43, (now += 1000 / fps));
      let out = analyzer.analyze(frame(200), 43, (now += 1000 / fps));
      for (let i = 0; i < fps / 20; i += 1) out = analyzer.analyze(frame(200), 43, (now += 1000 / fps)); // 50 ms of a held bass note
      return out.bass;
    };
    expect(Math.abs(level(30) - level(120))).toBeLessThan(0.12);
  });
  it('never fires on silence or a constant tone', () => {
    const analyzer = createBeatAnalyzer();
    let now = 0;
    const hits = Array.from({ length: 200 }, () => analyzer.analyze(frame(0), 43, (now += 16)).beat).filter(Boolean);
    expect(hits).toHaveLength(0);
    const steady = Array.from({ length: 200 }, () => analyzer.analyze(frame(140), 43, (now += 16)).beat);
    // v0.11.2: kick OR snare onsets count, so the ramp-up from silence may register on both bands (at most 2 hits)...
    expect(steady.filter(Boolean).length).toBeLessThanOrEqual(2);
    // ...but a tone that just keeps going must never keep pulsing once it is the new normal.
    expect(steady.slice(100).filter(Boolean)).toHaveLength(0);
  });
  it('fires again after the gap, and reset clears state', () => {
    const analyzer = createBeatAnalyzer();
    let now = 0;
    for (let i = 0; i < 60; i += 1) analyzer.analyze(frame(60), 43, (now += 16));
    expect(analyzer.analyze(frame(230), 43, (now += 16)).beat).toBe(true);
    for (let i = 0; i < 20; i += 1) analyzer.analyze(frame(60), 43, (now += 16));
    expect(analyzer.analyze(frame(230), 43, now + 16).beat).toBe(true);
    analyzer.reset();
    const after = analyzer.analyze(frame(0), 43, 1);
    expect(after.pulse).toBe(0);
    expect(after.beat).toBe(false);
  });
  it('still pulses on a quiet recording (same hits ~30 dB lower)', () => {
    const analyzer = createBeatAnalyzer();
    let now = 0;
    for (let i = 0; i < 80; i += 1) analyzer.analyze(frame(18), 43, (now += 16));
    let hits = 0;
    for (let k = 0; k < 4; k += 1) {
      if (analyzer.analyze(frame(60), 43, (now += 16)).beat) hits += 1;
      for (let i = 0; i < 30; i += 1) analyzer.analyze(frame(18), 43, (now += 16));
    }
    expect(hits).toBeGreaterThanOrEqual(3);
  });
  it('pulses on drums even when there is no bass at all (phone-speaker style mix)', () => {
    const analyzer = createBeatAnalyzer();
    const mids = (level: number): Uint8Array => {
      const bins = new Uint8Array(512);
      for (let i = 0; i < 512; i += 1) bins[i] = i * 43 >= 300 && i * 43 < 5000 ? level : 2;
      return bins;
    };
    let now = 0;
    for (let i = 0; i < 80; i += 1) analyzer.analyze(mids(40), 43, (now += 16));
    let hits = 0;
    for (let k = 0; k < 4; k += 1) {
      if (analyzer.analyze(mids(150), 43, (now += 16)).beat) hits += 1;
      for (let i = 0; i < 30; i += 1) analyzer.analyze(mids(40), 43, (now += 16));
    }
    expect(hits).toBeGreaterThanOrEqual(3);
  });
  it('splits energy into bass / mid / treble', () => {
    const analyzer = createBeatAnalyzer();
    const bins = new Uint8Array(512);
    for (let i = 0; i < 512; i += 1) bins[i] = i * 43 < 150 ? 255 : 0;
    let levels = analyzer.analyze(bins, 43, 0);
    for (let i = 1; i < 20; i += 1) levels = analyzer.analyze(bins, 43, i * 16);
    expect(levels.bass).toBeGreaterThan(0.9);
    expect(levels.treble).toBeLessThan(0.05);
  });
  it('logBars fills every bar within 0..1', () => {
    const out = new Float32Array(32);
    logBars(frame(200), 43, out);
    expect([...out].every((v) => v >= 0 && v <= 1)).toBe(true);
    expect(out[0]).toBeGreaterThan(out[31] as number);
  });
});

describe('eq presets', () => {
  it('every preset has ten bands within range and flat matches', () => {
    for (const preset of EQ_PRESETS) {
      expect(preset.gains).toHaveLength(EQ_BANDS.length);
      expect(preset.gains.every((g) => g >= -12 && g <= 12)).toBe(true);
    }
    expect(matchPreset(EQ_PRESETS[0]!.gains)).toBe('flat');
    expect(matchPreset([1, 0, 0, 0, 0, 0, 0, 0, 0, 0])).toBe('custom');
  });
  it('clamps and rounds to half dB, and never raises the pre-amp', () => {
    expect(clampDb(99)).toBe(12);
    expect(clampDb(-99)).toBe(-12);
    expect(clampDb(2.26)).toBe(2.5);
    expect(clampDb(Number.NaN)).toBe(0);
    expect(preampFor([0, 0, 0])).toBe(1);
    expect(preampFor([6, 0, -3])).toBeCloseTo(0.501, 2);
  });
});

function fakeContext(): { context: AudioContextLike; filters: BiquadLike[]; gains: GainLike[]; analyser: { value?: AnalyserLike }; connections: [unknown, unknown][] } {
  const connections: [unknown, unknown][] = [];
  const filters: BiquadLike[] = [];
  const gains: GainLike[] = [];
  const analyser: { value?: AnalyserLike } = {};
  const node = () => ({ connect: function (this: unknown, next: unknown) { connections.push([this, next]); return next; }, disconnect: () => undefined });
  const context: AudioContextLike = {
    sampleRate: 44_100,
    state: 'suspended',
    destination: { name: 'destination' },
    resume: async () => undefined,
    close: async () => undefined,
    createMediaElementSource: () => node(),
    createBiquadFilter: () => {
      const f = { ...node(), type: '', frequency: { value: 0 }, gain: { value: 0 }, Q: { value: 0 } };
      filters.push(f);
      return f;
    },
    createGain: () => {
      const g = { ...node(), gain: { value: 1 } };
      gains.push(g);
      return g;
    },
    createAnalyser: () => {
      const a = { ...node(), fftSize: 0, smoothingTimeConstant: 0, minDecibels: 0, maxDecibels: 0, frequencyBinCount: 512, getByteFrequencyData: (into: Uint8Array) => into.fill(9) };
      analyser.value = a;
      return a;
    },
  };
  return { context, filters, gains, analyser, connections };
}

describe('audio engine', () => {
  it('builds source -> 10 filters -> gain -> analyser -> fade -> destination once', () => {
    const fake = fakeContext();
    const engine = createAudioEngine({ element: {}, createContext: () => fake.context });
    expect(engine.connected).toBe(false);
    expect(engine.connect()).toBe(true);
    expect(engine.connect()).toBe(true);
    expect(fake.filters).toHaveLength(10);
    expect(fake.filters[0]!.type).toBe('lowshelf');
    expect(fake.filters[9]!.type).toBe('highshelf');
    expect(fake.connections).toHaveLength(10 + 1 + 1 + 1 + 1); // source->f0 ... f9->gain, gain->analyser, analyser->fade, fade->destination
    expect(fake.connections.at(-1)![1]).toBe(fake.context.destination);
    expect(engine.binHz).toBeCloseTo(44_100 / 1024);
  });
  it('applies gains only while enabled, with automatic headroom', () => {
    const fake = fakeContext();
    const engine = createAudioEngine({ element: {}, createContext: () => fake.context });
    engine.connect();
    engine.setGains([6, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(fake.filters[0]!.gain.value).toBe(0); // disabled
    engine.setEqEnabled(true);
    expect(fake.filters[0]!.gain.value).toBe(6);
    expect(fake.gains[0]!.gain.value).toBeCloseTo(0.501, 2);
    engine.setEqEnabled(false);
    expect(fake.gains[0]!.gain.value).toBe(1);
  });
  it('reads frequencies and degrades safely when Web Audio is missing', () => {
    const fake = fakeContext();
    const engine = createAudioEngine({ element: {}, createContext: () => fake.context });
    const into = new Uint8Array(512);
    expect(engine.readFrequencies(into)).toBe(false);
    engine.connect();
    expect(engine.readFrequencies(into)).toBe(true);
    expect(into[0]).toBe(9);

    const errors: unknown[] = [];
    const broken = createAudioEngine({ element: {}, createContext: () => { throw new Error('no audio'); }, onError: (e) => errors.push(e) });
    expect(broken.connect()).toBe(false);
    expect(broken.connect()).toBe(false);
    expect(errors).toHaveLength(1); // not retried every frame
    expect(broken.readFrequencies(into)).toBe(false);
    expect(() => broken.setGains([1])).not.toThrow();
  });
});

describe('beat analyzer on phonk-style tracks (huge steady 808 bass, cowbell on the off-beats)', () => {
  const phonk = (cowbell: boolean): Uint8Array => {
    const bins = new Uint8Array(512);
    for (let i = 0; i < 512; i += 1) {
      const hz = i * 43;
      bins[i] = hz < 150 ? 235 : hz < 2000 ? (cowbell && hz >= 600 && hz < 1100 ? 200 : 110) : 40; // the bass never lets go; only the cowbell band comes and goes
    }
    return bins;
  };
  it('still marks most cowbell hits although the bass never dips', () => {
    const analyzer = createBeatAnalyzer();
    let now = 0;
    for (let i = 0; i < 120; i += 1) analyzer.analyze(phonk(false), 43, (now += 16));
    let hits = 0;
    const hitCount = 10;
    for (let k = 0; k < hitCount; k += 1) {
      if (analyzer.analyze(phonk(true), 43, (now += 16)).beat) hits += 1;
      for (let i = 0; i < 2; i += 1) analyzer.analyze(phonk(true), 43, (now += 16));
      for (let i = 0; i < 12; i += 1) analyzer.analyze(phonk(false), 43, (now += 16));
    }
    expect(hits).toBeGreaterThanOrEqual(7);
  });
});

/** A fake context that also has the 8D nodes. */
function spatialContext() {
  const base = fakeContext();
  const log: string[] = [];
  const param = (name: string) => ({ _name: name, value: 0, setTargetAtTime(target: number) { (this as { value: number }).value = target; } });
  const node = () => ({ connect: (next: unknown) => next, disconnect: (next?: unknown) => { log.push(`disconnect:${next === undefined ? 'all' : 'one'}`); } });
  const panner = { ...node(), panningModel: '', distanceModel: '', refDistance: 0, rolloffFactor: 0, positionX: param('x'), positionY: param('y'), positionZ: param('z') };
  const oscillators: { frequency: { value: number }; started: boolean }[] = [];
  const context: AudioContextLike = {
    ...base.context,
    currentTime: 0,
    createGain: () => ({ ...node(), gain: param('g') }),
    createPanner: () => panner,
    createOscillator: () => { const o = { ...node(), type: 'sine', frequency: param('f'), started: false, setPeriodicWave: () => undefined, start() { o.started = true; }, stop: () => undefined }; oscillators.push(o); return o; },
    createConvolver: () => ({ ...node(), buffer: undefined }),
    createBuffer: (_channels: number, length: number) => { const data = [new Float32Array(length), new Float32Array(length)]; return { getChannelData: (c: number) => data[c] as Float32Array }; },
    createPeriodicWave: () => ({}),
  };
  return { ...base, context, panner, oscillators, log };
}

describe('8D audio in the engine', () => {
  it('builds an HRTF panner at the orbit distance, driven by two running oscillators, and reports itself available', () => {
    const fake = spatialContext();
    const engine = createAudioEngine({ element: {}, createContext: () => fake.context });
    engine.connect();
    expect(engine.spatialAvailable).toBe(true);
    expect(fake.panner.panningModel).toBe('HRTF');
    expect(fake.panner.refDistance).toBe(2);
    expect(fake.oscillators).toHaveLength(2);
    expect(fake.oscillators.every((o) => o.started)).toBe(true);
  });
  it('speed is the oscillators\' frequency and changes live', () => {
    const fake = spatialContext();
    const engine = createAudioEngine({ element: {}, createContext: () => fake.context });
    engine.connect();
    engine.setSpatial({ enabled: true, secondsPerTurn: 8, width: 0.7, room: 0.3, direction: 'clockwise' });
    expect(fake.oscillators[0]?.frequency.value).toBeCloseTo(1 / 8);
    engine.setSpatial({ enabled: true, secondsPerTurn: 20, width: 0.7, room: 0.3, direction: 'counter' });
    expect(fake.oscillators[1]?.frequency.value).toBeCloseTo(1 / 20);
  });
  it('settings given before the graph exists are applied when it is built; turning it off unplugs the branch after the crossfade', async () => {
    const fake = spatialContext();
    const engine = createAudioEngine({ element: {}, createContext: () => fake.context });
    engine.setSpatial({ enabled: true, secondsPerTurn: 10, width: 1, room: 0, direction: 'clockwise' });
    engine.connect();
    expect(fake.oscillators[0]?.frequency.value).toBeCloseTo(0.1);
    engine.setSpatial({ enabled: false, secondsPerTurn: 10, width: 1, room: 0, direction: 'clockwise' });
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(fake.log).toContain('disconnect:one');
  });
  it('a browser without the 8D nodes keeps everything else working', () => {
    const fake = fakeContext();
    const engine = createAudioEngine({ element: {}, createContext: () => fake.context });
    expect(engine.connect()).toBe(true);
    expect(engine.spatialAvailable).toBe(false);
    expect(() => engine.setSpatial({ enabled: true, secondsPerTurn: 10, width: 1, room: 0, direction: 'clockwise' })).not.toThrow();
  });
});
