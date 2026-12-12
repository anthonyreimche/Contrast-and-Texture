// The panel, in the order of the module it ports: the base detail level with
// the highlights and shadows it sets the size of, the three local contrast
// bands, then the filter. Gains and halo control show as percentages, noise
// bias in thousandths, so every value the module allows fits core's value box.
//
// It edits whatever useParamScope hands it: the photo's bag in the dock, a
// mask's in the Masking panel. A drag writes the value live and commits on
// release, so one gesture is one undo step; the stage derives the draw count
// from it. The sliders that only shape the change say so in a tooltip on their
// label, as the module does nothing until a gain moves. A typed value lands on
// the slider's step and within the module's limits, as the panel shows it.
//
// In the dock it sits in core's Panel, which insets it as core's own panels;
// in a mask it adds no inset, as the mask's other sub-panels.

import { DEFAULT_PARAMS, SOFT_RANGES, type Params } from "./model";
import { clamp, qualified, readParams } from "./params";
import { React, api } from "./rt";

interface Control {
  key: keyof Params;
  label: string;
  /** Shown value per stored unit (100 for a percentage). */
  factor: number;
  step: number;
  tip?: string;
}

// Core's Slider prints its value as given, so a product like 0.07 * 100 would
// show as 7.000000000000001. Scaled to whole numbers first, as 12.35 / 0.1
// falls short of 123.5.
const snap = (v: number, step: number) => {
  const decimals = (String(step).split(".")[1] ?? "").length;
  const scale = 10 ** decimals;
  return Number((Math.round((v * scale) / Math.round(step * scale)) * step).toFixed(decimals));
};

// Core prints a positive value with a "+", in a box five characters wide at
// Larger text. A value typed past a slider's end, such as Detail level 12.35,
// lands on tenths, or whole numbers, where its step's would not fit.
const BOX_CHARACTERS = 5;
const printed = (v: number) => (v > 0 ? `+${v}` : String(v));

function snapShown(v: number, step: number): number {
  let coarser = step;
  let shown = snap(v, coarser);
  while (coarser < 1 && printed(shown).length > BOX_CHARACTERS) {
    coarser = Math.min(coarser * 10, 1);
    shown = snap(v, coarser);
  }
  return shown;
}

const control = (key: keyof Params, label: string, factor = 1, step = 0.01, tip?: string): Control => ({ key, label, factor, step, tip });

const BASE: Control[] = [
  control("detailLevel", "Detail level", 1, 0.01, "The size of detail the other sliders work on. Does nothing while Coarse, Medium, Fine, Highlights and Shadows are all 0."),
  control("highlights", "Highlights"),
  control("shadows", "Shadows"),
];
const BANDS: Control[] = [
  control("coarse", "Coarse", 100, 1),
  control("medium", "Medium", 100, 1),
  control("fine", "Fine", 100, 1),
];
const FILTER: Control[] = [
  control("haloControl", "Halo control", 100, 1, "Higher holds edges more strictly, so no halos. Does nothing while Coarse, Medium, Fine, Highlights and Shadows are all 0."),
  control("noiseBias", "Noise bias", 1000, 0.1, "Keeps shadow noise from being boosted as detail. In thousandths. Does nothing while Coarse, Medium, Fine, Highlights and Shadows are all 0."),
];

export const TITLE = "Contrast & Texture";

export function ContrastTexturePanel() {
  const { Panel, Slider } = api.components;
  const { Section, Stack } = api.ui;
  const scope = api.develop.useParamScope();
  const params = readParams(scope.getParams());
  const t = api.i18n.useT();

  const slider = (c: Control) => {
    const range = SOFT_RANGES[c.key];
    return (
      <Slider
        key={c.key}
        label={t(c.label)}
        title={c.tip && t(c.tip)}
        value={snapShown(params[c.key] * c.factor, c.step)}
        min={range.min * c.factor}
        max={range.max * c.factor}
        step={c.step}
        defaultValue={snapShown(DEFAULT_PARAMS[c.key] * c.factor, c.step)}
        onChange={(shown) => scope.setParams({ [qualified(c.key)]: clamp(snapShown(shown, c.step) / c.factor, c.key) })}
        onCommit={() => scope.commit(`${TITLE} ${c.label.toLowerCase()}`)}
      />
    );
  };

  const content = (
    <Stack gap={4}>
      <Stack gap={2}>{BASE.map(slider)}</Stack>
      <Section title={t("Local contrast")}>
        <Stack gap={2}>{BANDS.map(slider)}</Stack>
      </Section>
      <Section title={t("Filter")}>
        <Stack gap={2}>{FILTER.map(slider)}</Stack>
      </Section>
    </Stack>
  );

  return scope.maskId === null ? <Panel id={TITLE} title={t(TITLE)}>{content}</Panel> : content;
}
