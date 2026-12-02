import { describe, expect, it } from "vitest";
import { DEFAULT_PARAMS } from "../src/model";
import { EDIT_KEYS, bagPatch, qualified, readParams, readUniforms, rederivePatch, resetPatch } from "../src/params";

describe("the bag", () => {
  it("reads darktable's defaults from an empty bag", () => {
    expect(readParams({})).toEqual(DEFAULT_PARAMS);
  });

  it("reads each key, clamped to the module's limits, and skips what isn't a number", () => {
    const p = readParams({
      [qualified("medium")]: 0.4,
      [qualified("fine")]: 9,
      [qualified("detailLevel")]: "3",
      [qualified("haloControl")]: Number.NaN,
    });
    expect(p).toMatchObject({ medium: 0.4, fine: 5, detailLevel: 5, haloControl: 0 });
  });

  it("reads the stage's values by their own keys, as deriveUniforms hands them over", () => {
    expect(readUniforms({ medium: 0.4, fine: 9, detailLevel: "3" })).toMatchObject({ medium: 0.4, fine: 5, detailLevel: 5 });
  });

  // The draw count is derived every frame; a stored one would be ignored.
  it("writes the edit and nothing else", () => {
    const p = { ...DEFAULT_PARAMS, coarse: 0.5, detailLevel: 3 };
    expect(bagPatch(p)).toEqual(Object.fromEntries(EDIT_KEYS.map((k) => [qualified(k), p[k]])));
  });

  it("resets every edit key to its default", () => {
    expect(resetPatch()).toEqual(Object.fromEntries(EDIT_KEYS.map((k) => [qualified(k), DEFAULT_PARAMS[k]])));
  });
});

describe("re-deriving", () => {
  it("leaves a bag without the edit alone", () => {
    expect(rederivePatch({ "other.stage.key": 1 })).toBeNull();
  });

  it("leaves an edit within the module's limits alone, whatever draw count an older version stored", () => {
    expect(rederivePatch(bagPatch({ ...DEFAULT_PARAMS, fine: 1 }))).toBeNull();
    expect(rederivePatch({ [qualified("fine")]: 1, [qualified("detailLevel")]: 2 })).toBeNull();
    expect(rederivePatch({ [qualified("fine")]: 1, [qualified("draws")]: 3 })).toBeNull();
  });

  // An older version stored typed values as they came; the shader read them raw
  // while the panel showed them clamped.
  it("brings a stored value outside the module's limits back within them", () => {
    const bag = { [qualified("coarse")]: 9, [qualified("detailLevel")]: 0, [qualified("noiseBias")]: -1 };
    expect(rederivePatch(bag)).toEqual({ [qualified("coarse")]: 5, [qualified("detailLevel")]: 1, [qualified("noiseBias")]: 0 });
  });
});
