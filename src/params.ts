// The param-bag contract. The edit is darktable's params as they are, under the
// stage's qualified keys; the shaders do commit_params()'s arithmetic. The
// pass's draw count, `draws`, is derived from the edit every frame (stage.ts)
// and never stored: 0 while the edit changes nothing, so an untouched photo
// never runs the cascade.

import { DEFAULT_PARAMS, RANGES, type Params } from "./model";

export const EXT_ID = "contrast-texture";
export const STAGE_ID = `${EXT_ID}.detail`;

export type EditKey = keyof Params;
export const EDIT_KEYS: readonly EditKey[] = [
  "coarse",
  "medium",
  "fine",
  "detailLevel",
  "haloControl",
  "noiseBias",
  "shadows",
  "highlights",
];
export const DRAWS_KEY = "draws" as const;

export const qualified = (key: EditKey | typeof DRAWS_KEY): string => `${STAGE_ID}.${key}`;

type Bag = Readonly<Record<string, unknown>>;
type Patch = Record<string, number>;

export const clamp = (v: number, key: EditKey) => Math.min(Math.max(v, RANGES[key].min), RANGES[key].max);

function readEach(valueOf: (key: EditKey) => unknown): Params {
  const out = { ...DEFAULT_PARAMS };
  for (const key of EDIT_KEYS) {
    const v = valueOf(key);
    if (typeof v === "number" && Number.isFinite(v)) out[key] = clamp(v, key);
  }
  return out;
}

/** `bag` is the host's untyped per-photo bag; a missing or non-finite value reads as darktable's default. */
export const readParams = (bag: Bag): Params => readEach((key) => bag[qualified(key)]);

/** The stage's uniform values by their own keys, as deriveUniforms hands them over. */
export const readUniforms = (values: Bag): Params => readEach((key) => values[key]);

/** The edit as the bag holds it. */
export function bagPatch(p: Params): Patch {
  const out: Patch = {};
  for (const key of EDIT_KEYS) out[qualified(key)] = p[key];
  return out;
}

/** What brings the bag's edit within the module's limits, as the panel shows
 *  it, when the bag holds otherwise. */
export function rederivePatch(bag: Bag): Patch | null {
  const p = readParams(bag);
  const out: Patch = {};
  for (const key of EDIT_KEYS) {
    const v = bag[qualified(key)];
    if (typeof v === "number" && Number.isFinite(v) && v !== p[key]) out[qualified(key)] = p[key];
  }
  return Object.keys(out).length > 0 ? out : null;
}

export const resetPatch = (): Patch => bagPatch(DEFAULT_PARAMS);
