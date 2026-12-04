import { describe, expect, it } from 'vitest';
import { burstOf, createParticles, edgeFade, glowPulseOf, MAX_DRIFT_FROM_HOME, MAX_PARTICLE_SPEED, SIDE_MARGIN, stepParticles, type ParticleInput } from './lyrics-particles.js';

const seeded = () => {
  let s = 1;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
};
const input: ParticleInput = { dt: 0.016, level: 0.3, onBeat: false, beat: 1, intensity: 1, width: 800, height: 600 };

describe('lyrics particles', () => {
  it('creates the requested number inside the box', () => {
    const p = createParticles(100, 800, 600, seeded());
    expect(p.count).toBe(100);
    expect([...p.x].every((v) => v >= SIDE_MARGIN && v <= 800 - SIDE_MARGIN)).toBe(true);
    expect([...p.y].every((v) => v >= 0 && v <= 600)).toBe(true);
  });

  it('a beat lights every particle and kicks it away from the centre', () => {
    const random = seeded();
    const p = createParticles(30, 800, 600, random);
    p.x.fill(700);
    p.home.fill(700);
    p.y.fill(300);
    p.vx.fill(0);
    stepParticles(p, { ...input, onBeat: true }, random);
    expect([...p.glow].every((g) => g > 0.9)).toBe(true);
    expect([...p.vx].every((v) => v > 0)).toBe(true);
  });

  it('beat strength 0 means no kick and no flash; a stronger setting kicks and lights more', () => {
    const make = () => {
      const p = createParticles(20, 800, 600, seeded());
      p.x.fill(700);
      p.home.fill(700);
      p.y.fill(300);
      p.vx.fill(0);
      return p;
    };
    const none = make();
    stepParticles(none, { ...input, onBeat: true, beat: 0 }, seeded());
    expect([...none.glow].every((g) => g === 0)).toBe(true);
    const mild = make();
    const hard = make();
    stepParticles(mild, { ...input, onBeat: true, beat: 0.5 }, seeded());
    stepParticles(hard, { ...input, onBeat: true, beat: 1.6 }, seeded());
    expect(hard.vx[0] as number).toBeGreaterThan(mild.vx[0] as number);
    expect(hard.glow[0] as number).toBeGreaterThan(mild.glow[0] as number);
  });

  it('glow decays and louder music moves particles faster', () => {
    const random = seeded();
    const quiet = createParticles(10, 800, 600, seeded());
    stepParticles(quiet, { ...input, onBeat: true }, random);
    for (let i = 0; i < 60; i += 1) stepParticles(quiet, input, random);
    expect([...quiet.glow].every((g) => g === 0)).toBe(true);
    const loud = createParticles(10, 800, 600, seeded());
    const slow = createParticles(10, 800, 600, seeded());
    const y0 = loud.y[0] as number;
    stepParticles(loud, { ...input, level: 1 }, seeded());
    stepParticles(slow, { ...input, level: 0 }, seeded());
    expect(y0 - (loud.y[0] as number)).toBeGreaterThan(y0 - (slow.y[0] as number));
  });

  it('after thousands of frames and hundreds of beats every particle is still inside the screen and under the speed cap', () => {
    const random = seeded();
    for (const intensity of [0.6, 1, 1.4]) {
      const p = createParticles(170, 1000, 700, random);
      for (let i = 0; i < 3000; i += 1) {
        stepParticles(p, { ...input, width: 1000, height: 700, level: 0.9, intensity, beat: 1.67, onBeat: i % 25 === 0 }, random);
        let worst = 0;
        let inside = true;
        for (let k = 0; k < p.count; k += 1) {
          const x = p.x[k] as number;
          const y = p.y[k] as number;
          if (x < SIDE_MARGIN || x > 1000 - SIDE_MARGIN || y < 0 || y > 700) inside = false;
          worst = Math.max(worst, Math.hypot(p.vx[k] as number, p.vy[k] as number));
        }
        if (!inside || worst > MAX_PARTICLE_SPEED * intensity + 0.01) throw new Error(`escaped at frame ${i}: inside=${String(inside)} speed=${worst}`);
      }
    }
  });

  it('a particle kicked towards the right edge turns back instead of leaving', () => {
    const random = seeded();
    const p = createParticles(1, 800, 600, random);
    p.x[0] = 797;
    p.y[0] = 300;
    p.vx[0] = 50;
    stepParticles(p, { ...input, level: 1 }, random);
    expect(p.x[0] as number).toBeLessThanOrEqual(800 - SIDE_MARGIN);
    expect(p.vx[0] as number).toBeLessThan(0);
  });

  it('edges fade: invisible at the very top and bottom, fully visible in the middle', () => {
    expect(edgeFade(0, 600)).toBe(0);
    expect(edgeFade(600, 600)).toBe(0);
    expect(edgeFade(300, 600)).toBe(1);
    expect(edgeFade(20, 600)).toBeGreaterThan(0);
    expect(edgeFade(20, 600)).toBeLessThan(edgeFade(60, 600));
  });

  it('is safe with a huge or negative dt and tiny canvases', () => {
    const p = createParticles(5, 100, 100, seeded());
    expect(() => stepParticles(p, { ...input, dt: 99, width: 100, height: 100 })).not.toThrow();
    expect(() => stepParticles(p, { ...input, dt: -1, width: 100, height: 100 })).not.toThrow();
    expect(() => stepParticles(p, { ...input, width: 4, height: 4 })).not.toThrow();
    expect([...p.x].every(Number.isFinite)).toBe(true);
  });
});

describe('what the particles burst on', () => {
  
  it('an analysed song bursts on real kicks and strong snares only; live sound on its own beat', () => {
    const hit = (band: 0 | 1 | 2, strength: number) => ({ band, strength });
    expect(burstOf({ source: 'map', beat: true, hits: [] })).toBe(false); // the grid beat alone is not a burst
    expect(burstOf({ source: 'map', beat: false, hits: [hit(0, 0.5)] })).toBe(true);
    expect(burstOf({ source: 'map', beat: false, hits: [hit(0, 0.2)] })).toBe(false);
    expect(burstOf({ source: 'map', beat: false, hits: [hit(1, 0.6)] })).toBe(true);
    expect(burstOf({ source: 'map', beat: false, hits: [hit(1, 0.3), hit(2, 1)] })).toBe(false);
    expect(burstOf({ source: 'live', beat: true, hits: [] })).toBe(true);
    expect(burstOf({ source: 'live', beat: false, hits: [hit(0, 1)] })).toBe(false);
  });
  it('the glow follows the drums for an analysed song and the pulse for live sound', () => {
    expect(glowPulseOf({ source: 'map', pulse: 1, kick: 0.2, snare: 0.5 })).toBeCloseTo(0.4);
    expect(glowPulseOf({ source: 'live', pulse: 0.7, kick: 0, snare: 0 })).toBe(0.7);
  });
});

describe('a long run of dense beats does not herd the particles into the corners (or out of sight)', () => {
  function seeded(seed: number): () => number {
    let a = seed;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  for (const [label, every] of [['a beat every half second', 0.5], ['a beat every quarter second', 0.25], ['a beat every 0.12 s', 0.12]] as const) {
    it(`${label}, at full strength: the sides stay thin, the middle stays filled, and the particles stay in view`, () => {
      const random = seeded(11);
      const W = 1200;
      const H = 700;
      const system = createParticles(170, W, H, random);
      let t = 0;
      let next = 0;
      let edge = 0;
      let middle = 0;
      let visible = 0;
      let samples = 0;
      for (let frame = 0; frame < 60 * 80; frame += 1) {
        t += 1 / 60;
        const onBeat = t >= next;
        if (onBeat) next += every;
        stepParticles(system, { dt: 1 / 60, level: 0.7, onBeat, beat: 1.67, intensity: 1.4, width: W, height: H }, random);
        if (t > 20 && frame % 300 === 0) {
          for (let i = 0; i < system.count; i += 1) {
            const x = (system.x[i] as number) / W;
            const y = (system.y[i] as number) / H;
            if (x < 0.1 || x > 0.9) edge += 1;
            if (x > 0.3 && x < 0.7) middle += 1;
            if (y > 0.12 && y < 0.88) visible += 1;
          }
          samples += system.count;
        }
      }
      expect(edge / samples).toBeLessThan(0.3);
      expect(middle / samples).toBeGreaterThan(0.3);
      expect(visible / samples).toBeGreaterThan(0.55);
    });
  }
  it('every particle keeps within a leash of its home column', () => {
    const random = seeded(5);
    const system = createParticles(60, 1000, 600, random);
    for (let frame = 0; frame < 600; frame += 1) stepParticles(system, { dt: 1 / 60, level: 1, onBeat: frame % 8 === 0, beat: 1.67, intensity: 1.4, width: 1000, height: 600 }, random);
    for (let i = 0; i < system.count; i += 1) expect(Math.abs((system.x[i] as number) - (system.home[i] as number))).toBeLessThanOrEqual(1000 * MAX_DRIFT_FROM_HOME + 1);
  });
});
