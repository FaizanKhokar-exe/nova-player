import { EQ_BANDS, clampDb, preampFor } from './eq-presets.js';
import { ORBIT_RADIUS, SPATIAL_DEFAULT, roomImpulse, swingFor, type SpatialConfig } from './spatial.js';

/**
 * The Web Audio graph behind the one `<audio>` element (Phase 11):
 *
 *   element -> 10 band EQ (biquads) -> pre-amp (auto headroom) -> [dry | 8D: HRTF panner circling on two oscillators + room] -> analyser -> speakers
 *
 * The analyser feeds the spectrum and the beat detector. The engine is built LAZILY (an AudioContext may only start
 * after a user gesture) and DEFENSIVELY: if anything about the graph is unavailable, `connect()` reports `false` and
 * playback carries on untouched through the element's own output, with the EQ and spectrum simply off.
 *
 * Needs a CORS-enabled media element (`crossOrigin = 'anonymous'`, set before the source): otherwise the browser
 * outputs silence from a MediaElementSource. The `raag-media` scheme sends the headers that make that work.
 */

export interface AudioEngine {
  /** Builds the graph (once). `false` when Web Audio is unavailable. Safe to call repeatedly. */
  connect(): boolean;
  /** Resumes a suspended context (call from a user gesture / when playback starts). */
  resume(): void;
  /** 0..1 master fade (smart fade-in/out, sleep fade). Applied after the analyser, so the spectrum keeps moving. No-op without a graph. */
  setFade(level: number): void;
  setEqEnabled(enabled: boolean): void;
  setGains(gains: readonly number[]): void;
  /** 8D audio, live: on/off (a short crossfade), speed, width, room, direction. No-op until the graph exists; applied when it is built. */
  setSpatial(config: SpatialConfig): void;
  /** False when this browser lacks what 8D needs (the rest of the engine is unaffected). */
  readonly spatialAvailable: boolean;
  /** Copies the current frequency data into `into` (length = `binCount`). `false` when there is no graph. */
  readFrequencies(into: Uint8Array): boolean;
  readonly binCount: number;
  /** Width of one frequency bin in Hz. */
  readonly binHz: number;
  readonly connected: boolean;
  /** Seconds between the audio element's clock and the sound leaving the speakers (the browser's own estimate; 0 when unknown). */
  readonly outputLatencySeconds: number;
  dispose(): void;
}

/** The slice of the Web Audio API the engine uses - so tests can supply a fake. */
export interface AudioContextLike {
  readonly sampleRate: number;
  readonly outputLatency?: number;
  readonly baseLatency?: number;
  readonly state: string;
  readonly destination: unknown;
  resume(): Promise<void>;
  close(): Promise<void>;
  createMediaElementSource(element: unknown): AudioNodeLike;
  createBiquadFilter(): BiquadLike;
  createGain(): GainLike;
  createAnalyser(): AnalyserLike;
  readonly currentTime?: number;
  /** The next five exist in every Chromium; a test double may leave them out, which simply turns 8D off. */
  createPanner?(): PannerLike;
  createOscillator?(): OscillatorLike;
  createConvolver?(): ConvolverLike;
  createBuffer?(channels: number, length: number, sampleRate: number): BufferLike;
  createPeriodicWave?(real: Float32Array, imag: Float32Array): unknown;
}
export interface ParamLike {
  value: number;
  setTargetAtTime?(target: number, start: number, timeConstant: number): unknown;
}
export interface PannerLike extends AudioNodeLike {
  panningModel: string;
  distanceModel: string;
  refDistance: number;
  rolloffFactor: number;
  readonly positionX: ParamLike;
  readonly positionY: ParamLike;
  readonly positionZ: ParamLike;
}
export interface OscillatorLike extends AudioNodeLike {
  type?: string;
  readonly frequency: ParamLike;
  setPeriodicWave?(wave: unknown): void;
  start(when?: number): void;
  stop?(when?: number): void;
}
export interface ConvolverLike extends AudioNodeLike {
  buffer: unknown;
  normalize?: boolean;
}
export interface BufferLike {
  getChannelData(channel: number): Float32Array;
}
export interface AudioNodeLike {
  connect(next: unknown): unknown;
  disconnect(next?: unknown): void;
}
export interface BiquadLike extends AudioNodeLike {
  type: string;
  readonly frequency: { value: number };
  readonly gain: { value: number };
  readonly Q: { value: number };
}
export interface GainLike extends AudioNodeLike {
  readonly gain: ParamLike;
}
export interface AnalyserLike extends AudioNodeLike {
  fftSize: number;
  smoothingTimeConstant: number;
  minDecibels: number;
  maxDecibels: number;
  readonly frequencyBinCount: number;
  getByteFrequencyData(into: Uint8Array): void;
}

export interface AudioEngineOptions {
  readonly element: unknown;
  readonly createContext?: () => AudioContextLike;
  readonly onError?: (error: unknown) => void;
  readonly fftSize?: number;
}

const FLAT = EQ_BANDS.map(() => 0);

/** The nodes of the 8D branch; `linked` says whether the preamp currently feeds it (it is unplugged while off, so it costs no CPU). */
interface SpatialGraph {
  readonly dry: GainLike;
  readonly wet: GainLike;
  readonly roomGain: GainLike;
  readonly xGain: GainLike;
  readonly oscillator: OscillatorLike;
  readonly panner: PannerLike;
  readonly entry: AudioNodeLike;
  readonly cosine: OscillatorLike;
  linked: boolean;
}

/** Eases a parameter to a value (a few ms of smoothing, no zipper noise); plain assignment where the browser/test double has no scheduling. */
function ease(context: AudioContextLike, param: ParamLike, target: number, timeConstant = 0.05): void {
  if (param.setTargetAtTime !== undefined && context.currentTime !== undefined) param.setTargetAtTime(target, context.currentTime, timeConstant);
  else param.value = target;
}

export function createAudioEngine(options: AudioEngineOptions): AudioEngine {
  const fftSize = options.fftSize ?? 1024;
  let context: AudioContextLike | undefined;
  let filters: BiquadLike[] = [];
  let preamp: GainLike | undefined;
  let fader: GainLike | undefined;
  let analyser: AnalyserLike | undefined;
  let source: AudioNodeLike | undefined;
  let failed = false;
  let eqEnabled = false;
  let gains: readonly number[] = FLAT;
  let spatial: SpatialConfig = SPATIAL_DEFAULT;
  let spatialGraph: SpatialGraph | undefined;
  let spatialTimer: ReturnType<typeof setTimeout> | undefined;

  const defaultContext = (): AudioContextLike => {
    const Ctor = (globalThis as { AudioContext?: new (config?: unknown) => AudioContextLike }).AudioContext;
    if (Ctor === undefined) throw new Error('Web Audio is not available');
    return new Ctor({ latencyHint: 'playback' });
  };

  function apply(): void {
    const active = eqEnabled ? gains : FLAT;
    filters.forEach((filter, index) => {
      filter.gain.value = clampDb(active[index] ?? 0);
    });
    if (preamp !== undefined) preamp.gain.value = preampFor(active.map(clampDb));
  }

  /** Builds the 8D branch beside the dry path (not plugged in yet). `undefined` when the browser cannot do it. */
  function buildSpatial(created: AudioContextLike, from: GainLike, to: AudioNodeLike, config: SpatialConfig): SpatialGraph | undefined {
    if (created.createPanner === undefined || created.createOscillator === undefined || created.createConvolver === undefined || created.createBuffer === undefined || created.createPeriodicWave === undefined) return undefined;
    const panner = created.createPanner();
    if (panner.positionX === undefined || panner.positionZ === undefined) return undefined;
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = ORBIT_RADIUS; // everything sits at or inside the orbit radius, so the level never rises above the original
    panner.rolloffFactor = 1;
    panner.positionX.value = 0;
    panner.positionZ.value = -ORBIT_RADIUS;
    // Two oscillators drive the position on the audio thread: sine -> x, cosine -> z. Speed is just their frequency, so it changes live, smoothly.
    const sine = created.createOscillator();
    sine.type = 'sine';
    const cosine = created.createOscillator();
    cosine.setPeriodicWave?.(created.createPeriodicWave(new Float32Array([0, 1]), new Float32Array([0, 0])));
    const xGain = created.createGain();
    const zGain = created.createGain();
    xGain.gain.value = ORBIT_RADIUS * swingFor(config.width);
    zGain.gain.value = -ORBIT_RADIUS;
    sine.connect(xGain);
    xGain.connect(panner.positionX);
    cosine.connect(zGain);
    zGain.connect(panner.positionZ);
    const wet = created.createGain();
    wet.gain.value = 0;
    const dry = created.createGain();
    dry.gain.value = 1;
    const convolver = created.createConvolver();
    const [left, right] = roomImpulse(created.sampleRate);
    const impulse = created.createBuffer(2, left.length, created.sampleRate);
    impulse.getChannelData(0).set(left);
    impulse.getChannelData(1).set(right);
    convolver.buffer = impulse;
    convolver.normalize = true;
    const roomGain = created.createGain();
    roomGain.gain.value = 0;
    from.connect(dry); // the dry path is always there
    dry.connect(to);
    panner.connect(wet);
    wet.connect(to);
    panner.connect(convolver);
    convolver.connect(roomGain);
    roomGain.connect(to);
    sine.start();
    cosine.start();
    return { dry, wet, roomGain, xGain, oscillator: sine, cosine, panner, entry: panner, linked: false };
  }

  function applySpatial(): void {
    const graph = spatialGraph;
    if (graph === undefined || context === undefined || preamp === undefined) return;
    const frequency = 1 / spatial.secondsPerTurn;
    graph.oscillator.frequency.value = frequency;
    graph.cosine.frequency.value = frequency;
    ease(context, graph.xGain.gain, (spatial.direction === 'counter' ? -1 : 1) * ORBIT_RADIUS * swingFor(spatial.width));
    ease(context, graph.roomGain.gain, spatial.enabled ? spatial.room * 0.55 : 0, 0.08);
    ease(context, graph.wet.gain, spatial.enabled ? 1 : 0, 0.06);
    ease(context, graph.dry.gain, spatial.enabled ? 0 : 1, 0.06);
    if (spatialTimer !== undefined) clearTimeout(spatialTimer);
    if (spatial.enabled && !graph.linked) {
      preamp.connect(graph.entry);
      graph.linked = true;
    } else if (!spatial.enabled && graph.linked) {
      // unplug after the crossfade has finished: the branch then costs nothing
      spatialTimer = setTimeout(() => {
        if (!spatial.enabled && spatialGraph === graph && graph.linked && preamp !== undefined) {
          try {
            preamp.disconnect(graph.entry);
          } catch {
            /* already unplugged */
          }
          graph.linked = false;
        }
      }, 400);
    }
  }

  const engine: AudioEngine = {
    connect() {
      if (context !== undefined) return true;
      if (failed) return false;
      try {
        const created = (options.createContext ?? defaultContext)();
        const node = created.createMediaElementSource(options.element);
        const bands = EQ_BANDS.map((frequency, index) => {
          const filter = created.createBiquadFilter();
          filter.type = index === 0 ? 'lowshelf' : index === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking';
          filter.frequency.value = frequency;
          filter.Q.value = 1.1;
          filter.gain.value = 0;
          return filter;
        });
        const gain = created.createGain();
        const analysis = created.createAnalyser();
        analysis.fftSize = fftSize;
        analysis.smoothingTimeConstant = 0.55; // lower = sharper hits for the beat detector (the bars ease on their own)
        analysis.minDecibels = -88;
        analysis.maxDecibels = -12;
        let previous: AudioNodeLike = node;
        for (const band of bands) {
          previous.connect(band);
          previous = band;
        }
        previous.connect(gain);
        const fade = created.createGain();
        // The 8D branch joins in front of the analyser (the spectrum shows what is heard); a failure there leaves the rest untouched.
        try {
          spatialGraph = buildSpatial(created, gain, analysis, spatial);
        } catch (error) {
          spatialGraph = undefined;
          try {
            options.onError?.(error);
          } catch {
            /* nothing sensible is left to do */
          }
        }
        if (spatialGraph === undefined) gain.connect(analysis);
        analysis.connect(fade);
        fade.connect(created.destination);
        fader = fade;
        context = created;
        source = node;
        filters = bands;
        preamp = gain;
        analyser = analysis;
        apply();
        applySpatial();
        return true;
      } catch (error) {
        failed = true; // do not retry a broken graph on every frame; playback keeps its normal output
        try {
          options.onError?.(error);
        } catch {
          /* nothing sensible is left to do */
        }
        return false;
      }
    },
    setFade(level) {
      if (fader !== undefined) fader.gain.value = Math.min(1, Math.max(0, level));
    },
    resume() {
      if (context === undefined || context.state !== 'suspended') return;
      void context.resume().catch(() => undefined);
    },
    setEqEnabled(enabled) {
      eqEnabled = enabled;
      apply();
    },
    setGains(next) {
      gains = next;
      apply();
    },
    setSpatial(config) {
      spatial = config;
      applySpatial();
    },
    get spatialAvailable() {
      return spatialGraph !== undefined;
    },
    readFrequencies(into) {
      if (analyser === undefined) return false;
      analyser.getByteFrequencyData(into);
      return true;
    },
    get binCount() {
      return analyser?.frequencyBinCount ?? fftSize / 2;
    },
    get binHz() {
      return context === undefined ? 22_050 / (fftSize / 2) : context.sampleRate / fftSize;
    },
    get connected() {
      return context !== undefined;
    },
    get outputLatencySeconds() {
      const reported = (context?.outputLatency ?? 0) > 0 ? (context?.outputLatency as number) : (context?.baseLatency ?? 0);
      return Number.isFinite(reported) ? Math.max(0, Math.min(0.5, reported)) : 0;
    },
    dispose() {
      try {
        source?.disconnect();
        for (const filter of filters) filter.disconnect();
        preamp?.disconnect();
        fader?.disconnect();
        analyser?.disconnect();
        void context?.close().catch(() => undefined);
        if (spatialTimer !== undefined) clearTimeout(spatialTimer);
        spatialGraph?.oscillator.stop?.();
        spatialGraph?.cosine.stop?.();
      } catch {
        /* closing is best effort */
      }
      context = undefined;
      analyser = undefined;
      preamp = undefined;
      spatialGraph = undefined;
      source = undefined;
      filters = [];
    },
  };
  return engine;
}
