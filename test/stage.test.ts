// The stage contract the host relies on, and what a draw may cost. Unit tests
// can't run GLSL; the GPU spec (test/gpu) renders it.

import { describe, expect, it } from "vitest";
import { DEFAULT_PARAMS, FIR_RADIUS, MAX_DRAWS, RANGES, drawCount } from "../src/model";
import { INLINE_GLSL, MAX_TAPS_PER_DRAW, PASS_GLSL, PASS_HELPERS, REGION_GLSL, glslLiteral } from "../src/glsl";
import { EDIT_KEYS, qualified, resetPatch, type EditKey } from "../src/params";
import { INLINE_KEYS, PASS_KEYS, detailStage } from "../src/stage";

const stage = detailStage();

describe("the stage", () => {
  it("reads the edited image in linear Rec. 2020, darktable's default working space", () => {
    expect(stage).toMatchObject({ phase: "scene-linear", reads: "current", space: { encoding: "linear", primaries: "rec2020" } });
  });

  it("runs one four-channel pass for as many draws as the edit needs", () => {
    expect(stage.passes).toHaveLength(1);
    expect(stage.passes?.[0]).toMatchObject({ channels: 4, iterations: { key: "draws", max: MAX_DRAWS } });
  });

  // Core registers a stage's inline uniforms as the photo's params: presets and
  // Copy Settings compare each with its default, and History names it.
  it("declares every edit key inline, with its label, default and limits, and the cascade's in the pass", () => {
    const inline = stage.uniforms.filter((u) => u.derived !== true);
    expect(inline.map((u) => u.key)).toEqual([...EDIT_KEYS]);
    for (const u of inline) {
      expect(u.label, u.key).toBeTruthy();
      expect(u.default, u.key).toBe(DEFAULT_PARAMS[u.key as EditKey]);
      expect(u.range, u.key).toMatchObject(RANGES[u.key as EditKey]);
    }
    expect(stage.passes?.[0].uniforms?.map((u) => u.key)).toEqual([...PASS_KEYS]);
    expect([...PASS_KEYS, ...INLINE_KEYS].sort()).toEqual([...EDIT_KEYS].sort());
  });

  // The sliders show the band amounts and the halo control x100, the noise bias
  // in thousandths; History and the readouts read the same through `display`.
  it("shows each value as its slider does", () => {
    const display = (key: string) => stage.uniforms.find((u) => u.key === key)?.display;
    for (const key of ["coarse", "medium", "fine", "haloControl"]) expect(display(key), key).toEqual({ scale: 100, decimals: 0 });
    expect(display("noiseBias")).toEqual({ scale: 1000, decimals: 1 });
    for (const key of ["detailLevel", "shadows", "highlights"]) expect(display(key), key).toBeUndefined();
  });

  // The host rewrites a uniform's key wherever the inline names it.
  it("names none of the cascade's keys in the inline glsl", () => {
    for (const key of PASS_KEYS) expect(INLINE_GLSL).not.toMatch(new RegExp(`\\b${key}\\b`));
  });

  it("works the draw count out from the edit, so no bag stores it", () => {
    const draws = stage.uniforms.find((u) => u.key === "draws");
    expect(draws).toMatchObject({ glslType: "int", default: 0, derived: true });
    expect(draws?.label).toBeUndefined();
    const values = { ...DEFAULT_PARAMS, coarse: 1, detailLevel: 3 };
    expect(stage.deriveUniforms?.(values)).toEqual({ draws: drawCount(values) });
    expect(stage.deriveUniforms?.({ ...DEFAULT_PARAMS })).toEqual({ draws: 0 });
  });

  it("derives the draw count from the edit within the module's limits", () => {
    const values = { ...DEFAULT_PARAMS, medium: 9, detailLevel: 0 };
    expect(stage.deriveUniforms?.(values)).toEqual({ draws: drawCount({ ...DEFAULT_PARAMS, medium: 5, detailLevel: 1 }) });
  });

  // Core counts a stage's row in Save Preset as changed when a registered
  // param differs from its default, or when a data key is in the bag at all
  // (registry.ts, collectPresetStages).
  describe("in Save Preset", () => {
    const changed = (bag: Record<string, unknown>) => {
      const params = stage.uniforms.filter((u) => u.derived !== true);
      const differs = params.some((u) => {
        const v = bag[qualified(u.key as EditKey)];
        return v !== undefined && JSON.stringify(v) !== JSON.stringify(u.default);
      });
      const dataKeys = (stage.dataKeys ?? []).map((k) => `${stage.id}.${k}`);
      return differs || dataKeys.some((k) => bag[k] !== undefined);
    };

    it("is unchanged after Reset to defaults", () => {
      expect(changed(resetPatch())).toBe(false);
      expect(changed({ ...resetPatch(), [qualified("draws")]: 0 })).toBe(false);
    });

    it("is unchanged with a slider moved and put back", () => {
      expect(changed({ [qualified("coarse")]: 0, [qualified("noiseBias")]: DEFAULT_PARAMS.noiseBias })).toBe(false);
    });

    it("is changed by any edit key off its default, the cascade's included", () => {
      for (const key of EDIT_KEYS) {
        const moved = key === "detailLevel" ? 4 : DEFAULT_PARAMS[key] + 0.25;
        expect(changed({ ...resetPatch(), [qualified(key)]: moved }), key).toBe(true);
      }
    });
  });

  it("is dormant while every gain and slope is 0", () => {
    expect(stage.dormantWhen).toEqual({ coarse: 0, medium: 0, fine: 0, shadows: 0, highlights: 0 });
  });

  it("changes nothing until the pass has drawn", () => {
    expect(INLINE_GLSL.trim().startsWith("if (draws > 0) {")).toBe(true);
  });

  it("can run inside masks", () => {
    expect(stage.mask).toEqual({ maskable: true });
  });
});

describe("a draw's cost", () => {
  it("reads at most the 21-tap blur's taps", () => {
    expect(MAX_TAPS_PER_DRAW).toBe(21);
    expect(PASS_GLSL).toContain(`for (int n = -${FIR_RADIUS}; n <= ${FIR_RADIUS}; n++)`);
    // The only loop that reads the target is the blur's; the others walk the levels.
    const reads = PASS_GLSL.split("\n").filter((line) => /ctx(At|Stats|StatsAt)\(/.test(line));
    const outsideLoop = reads.filter((line) => !line.includes("sum +="));
    const fetches = outsideLoop.reduce((n, line) => n + (line.match(/ctx(At|Stats|StatsAt)\(/g)?.length ?? 0), 0);
    expect(fetches).toBeLessThanOrEqual(16);
  });

  it("runs every loop that reads the target for at most that many taps", () => {
    const lines = PASS_GLSL.split("\n");
    const loops = lines.flatMap((line, i) => {
      const m = line.match(/for \(int \w+ = (-?\d+); \w+ (<=?) (-?\d+);/);
      if (!m) return [];
      const body = lines.slice(i + 1, i + 8).join("\n");
      if (!/ctx(At|Stats|StatsAt)\(/.test(body)) return [];
      return [Number(m[3]) - Number(m[1]) + (m[2] === "<=" ? 1 : 0)];
    });
    expect(loops).toEqual([MAX_TAPS_PER_DRAW, 16, 15]);
  });

  // Most draws change a small grid in the corner; the host draws only what the
  // region names, so the rest of the frame costs nothing.
  it("draws only the texels it or the draw before it changes", () => {
    expect(stage.passes?.[0].region).toBe(REGION_GLSL);
    expect(PASS_HELPERS).toMatch(/ivec4 ctxRegion\(\)/);
    expect(PASS_GLSL).not.toContain("discard");
  });

  it("schedules the region and the draw alike", () => {
    expect(PASS_HELPERS.match(/ctxSchedule\(/g)?.length).toBe(2);
    expect(PASS_GLSL).toContain("ctxSchedule(size, level, phase, maxLevel, total);");
  });

  // The programs' ints are mediump unless declared highp: 16 bits where the
  // driver honours precision (Mesa behind ANGLE's GLES backend), which
  // scrambles a float's 32 bits.
  it("holds a float's bits in highp ints", () => {
    const src = [PASS_HELPERS, PASS_GLSL, INLINE_GLSL].join("\n").replace(/\/\/[^\n]*/g, " ");
    const fromBits = [...src.matchAll(/\bu?intBitsToFloat\s*\(([^;]*);/g)];
    expect(fromBits.length).toBeGreaterThan(0);
    for (const { 1: arg, index } of fromBits) {
      expect(arg).not.toMatch(/\bu?int\s*\(/);
      for (const [name] of arg.matchAll(/\b[A-Za-z_]\w*\b(?!\s*\()/g)) {
        // The nearest declaration above the use is the one in scope.
        const declared = [...src.slice(0, index).matchAll(new RegExp(`(highp\\s+)?\\bu?int\\s+${name}\\s*[=;,)]`, "g"))].at(-1);
        if (declared) expect({ name, highp: Boolean(declared[1]) }).toEqual({ name, highp: true });
      }
    }
  });

  // Mediump ints wrap past 32767 and float(int) rounds above 2048 on Mesa: the
  // pass's schedule, taps and 1 << 3j strides read sizes of thousands of pixels.
  // One precision lead covers the helpers and the pass body that follows them.
  it("makes every int in the pass highp, and nothing inline", () => {
    expect(PASS_HELPERS.replace(/\/\/.*/g, "").trimStart()).toMatch(/^precision highp int;/);
    for (const src of [INLINE_GLSL, REGION_GLSL]) expect(src).not.toMatch(/precision\s+highp\s+int/);
  });

  it("names no GLSL built-in as a variable", () => {
    for (const name of ["step", "smooth", "filter", "active", "input", "output", "sample"]) {
      expect(PASS_GLSL).not.toMatch(new RegExp(`\\b(int|float|vec2|vec4|ivec2)\\s+${name}\\b`));
    }
  });

  it("writes float literals GLSL ES accepts", () => {
    expect(glslLiteral(1)).toBe("1.0");
    expect(glslLiteral(0.1845)).toBe("0.1845");
    expect(Number(glslLiteral(2 ** -16))).toBeCloseTo(2 ** -16, 14);
    expect(glslLiteral(2 ** -16)).toContain(".");
    expect(PASS_HELPERS).not.toMatch(/[^\w.]\d+e-?\d/);
  });
});
