// The inline's arithmetic, run on the CPU: INLINE_GLSL is a handful of float
// statements, so a few rewrites make it JavaScript. Doubles hold what float32
// can't, so a channel the GPU would carry as inf shows up here as a value past
// float32's range.

import { describe, expect, it } from "vitest";
import { INLINE_GLSL, MAX_OUTPUT } from "../src/glsl";
import { PIVOT } from "../src/model";

type Vec3 = [number, number, number];

interface Inline {
  /** (detail sum in EV, base luminance, log2 of the pivot): the pass's result. */
  stageResult: { x: number; y: number; z: number };
  shadows: number;
  highlights: number;
  lin: Vec3;
}

function runInline({ stageResult, shadows, highlights, lin }: Inline): Vec3 {
  const js = INLINE_GLSL.replace(/\b(?:float|int)\s+/g, "let ").replace(/\blin \*= ([^;]+);/g, "lin = lin.map((v) => v * ($1));");
  const body = `let lin = rgb; ${js}; return lin;`;
  const run = new Function("stageResult", "shadows", "highlights", "draws", "rgb", "exp2", "log2", "max", "min", "abs", "clamp", body);
  const rgb = Object.defineProperties([...lin], {
    r: { get: () => lin[0] },
    g: { get: () => lin[1] },
    b: { get: () => lin[2] },
  });
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
  return run(stageResult, shadows, highlights, 1, rgb, (v: number) => 2 ** v, Math.log2, Math.max, Math.min, Math.abs, clamp) as Vec3;
}

const pivotLog = Math.log2(PIVOT + 0.001);
const at = (lum: number, x = 0) => ({ x, y: lum, z: pivotLog });
const float32Max = 3.4028234663852886e38;
/** MAX_OUTPUT, to the rounding of exp2(log2(x)). */
const limit = MAX_OUTPUT * (1 + 2 ** -20);

describe("the inline's multiplier", () => {
  it("leaves an ordinary edit as darktable has it", () => {
    const lum = 2;
    const ev = Math.log2(lum) - pivotLog;
    const want = 2 ** (0.25 + (2 ** 1 * ev - ev));
    const out = runInline({ stageResult: at(lum, 0.25), shadows: 0, highlights: 1, lin: [1.5, 2, 2.5] });
    expect(out[0]).toBeCloseTo(1.5 * want, 9);
    expect(out[2]).toBeCloseTo(2.5 * want, 9);
  });

  // Highlights at +5 is a slope of 32: a pixel a few stops over the pivot
  // takes 2^150 and more, inf in float32, and the stages after it make it black.
  it.each([4, 5])("keeps the brightest parts finite and blown at highlights %i", (highlights) => {
    for (const lum of [0.5, 2, 4, 10, 100, 1e4]) {
      const lin: Vec3 = [lum * 0.9, lum, lum * 1.1];
      const out = runInline({ stageResult: at(lum), shadows: 0, highlights, lin });
      for (let c = 0; c < 3; c++) {
        expect(Number.isFinite(Math.fround(out[c])), `lum ${lum}`).toBe(true);
        expect(Math.abs(out[c]), `lum ${lum}`).toBeLessThanOrEqual(limit);
        expect(out[c], `lum ${lum}`).toBeGreaterThanOrEqual(lin[c]);
      }
      expect(out[2] / out[0], `lum ${lum}`).toBeCloseTo(1.1 / 0.9, 9);
    }
  });

  it("holds every limit at once finite, a negative channel included", () => {
    const out = runInline({ stageResult: at(50, 120), shadows: -5, highlights: 5, lin: [-3, 50, 60] });
    for (const v of out) expect(Math.abs(v)).toBeLessThan(float32Max);
    for (const v of out) expect(Math.abs(v)).toBeLessThanOrEqual(limit);
  });

  it("never darkens a channel already past the limit", () => {
    const lin: Vec3 = [1e5, 1e5, 1e5];
    const out = runInline({ stageResult: at(1e5), shadows: 0, highlights: 5, lin });
    expect(out).toEqual(lin);
  });

  it("still darkens with highlights below 0", () => {
    const lin: Vec3 = [8, 8, 8];
    const out = runInline({ stageResult: at(8), shadows: 0, highlights: -2, lin });
    expect(out[0]).toBeLessThan(8);
  });
});
