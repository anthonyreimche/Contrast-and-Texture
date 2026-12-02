import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { activate } from "../src/index";
import { ContrastTexturePanel } from "../src/Panel";
import { qualified, type EditKey } from "../src/params";
import { React } from "../src/rt";
import { fakeApi } from "./support/fake-api";

function setup(params: Record<string, unknown> = {}, maskId: string | null = null) {
  const rig = fakeApi(params, maskId);
  activate(rig.api);
  const view = render(<ContrastTexturePanel />);
  const slider = (label: string) => {
    const found = rig.sliders(view.container).find((s) => s.label === label);
    if (!found) throw new Error(`no slider ${label}`);
    return found;
  };
  return { rig, view, slider };
}

afterEach(cleanup);

describe("the panel", () => {
  it("lists the module's controls in its order", () => {
    const { rig, view } = setup();
    expect(rig.sliders(view.container).map((s) => s.label)).toEqual([
      "Detail level",
      "Highlights",
      "Shadows",
      "Coarse",
      "Medium",
      "Fine",
      "Halo control",
      "Noise bias",
    ]);
    expect([...view.container.querySelectorAll("h3")].map((h) => h.textContent)).toEqual(["Local contrast", "Filter"]);
  });

  it("shows darktable's defaults and soft ranges, gains and halo control in percent", () => {
    const { slider } = setup();
    expect(slider("Detail level")).toMatchObject({ value: 5, min: 1, max: 10, defaultValue: 5 });
    expect(slider("Medium")).toMatchObject({ value: 0, min: -100, max: 150, defaultValue: 0 });
    expect(slider("Halo control")).toMatchObject({ min: -500, max: 500 });
    expect(slider("Noise bias")).toMatchObject({ value: 1, min: 0, max: 200, step: 0.1, defaultValue: 1 });
  });

  // Core's value box holds five characters at Larger text; "+0.1234" and, at
  // the module's limit in ten-thousandths, "+10000" were cut off.
  it("shows noise bias in thousandths, so its value fits core's value box", () => {
    const { rig, slider } = setup({ [qualified("noiseBias")]: 0.0999 });
    expect(slider("Noise bias").value).toBe(99.9);
    act(() => slider("Noise bias").onChange(12.3));
    expect(rig.params()[qualified("noiseBias")]).toBeCloseTo(0.0123, 10);
    act(() => slider("Noise bias").onChange(5000));
    expect(rig.params()[qualified("noiseBias")]).toBe(1);
    expect(slider("Noise bias").value).toBe(1000);
  });

  it("snaps the shown value to the slider's step, as core prints it raw", () => {
    const { slider } = setup({ [qualified("coarse")]: 0.07, [qualified("medium")]: 0.0938, [qualified("noiseBias")]: 0.00123 });
    expect(slider("Coarse").value).toBe(7);
    expect(slider("Medium").value).toBe(9);
    expect(slider("Noise bias").value).toBe(1.2);
  });

  it("sits in core's Panel in the dock, its groups spaced as Detail's", () => {
    const { view } = setup();
    const panel = view.container.firstElementChild;
    expect(panel?.getAttribute("data-panel")).toBe("Contrast & Texture");
    const root = panel?.firstElementChild;
    expect(root?.getAttribute("data-stack")).toBe("4");
    expect(root?.getAttribute("style")).toBeNull();
    const groups = [...view.container.querySelectorAll("[data-stack='2']")];
    expect(groups.map((g) => g.querySelectorAll("[data-slider]").length)).toEqual([3, 3, 2]);
  });

  it("adds no inset of its own in a mask, as the mask's other sub-panels", () => {
    const { view } = setup({}, "m1");
    expect(view.container.querySelector("[data-panel]")).toBeNull();
    const root = view.container.firstElementChild;
    expect(root?.getAttribute("data-stack")).toBe("4");
    expect(root?.getAttribute("style")).toBeNull();
  });

  it("keeps a typed value within the module's limits, so it renders as it shows", () => {
    const { rig, slider } = setup({ [qualified("medium")]: 1 });
    const typed: [string, number, EditKey, number][] = [
      ["Coarse", 900, "coarse", 5],
      ["Coarse", -250, "coarse", -1],
      ["Shadows", -7, "shadows", -5],
      ["Highlights", 7, "highlights", 5],
      ["Halo control", 2000, "haloControl", 10],
      ["Noise bias", 20000, "noiseBias", 1],
      ["Noise bias", -5, "noiseBias", 0],
      ["Detail level", 0, "detailLevel", 1],
      ["Detail level", -3, "detailLevel", 1],
      ["Detail level", 40, "detailLevel", 15],
    ];
    for (const [label, shown, key, stored] of typed) {
      act(() => slider(label).onChange(shown));
      expect(rig.params()[qualified(key)], `${label} ${shown}`).toBe(stored);
    }
  });

  // Core prints the value as "+" and the number in a box five characters wide
  // at Larger text: "+12.35" showed as "+12.3".
  it("shows a value typed past a slider's end within five characters, on tenths where it must", () => {
    const { rig, slider } = setup();
    const width = (v: number) => (v > 0 ? `+${v}` : String(v)).length;
    act(() => slider("Detail level").onChange(12.35));
    expect(rig.params()[qualified("detailLevel")]).toBe(12.4);
    expect(slider("Detail level").value).toBe(12.4);
    act(() => slider("Detail level").onChange(9.99));
    expect(slider("Detail level").value).toBe(9.99);
    const typed: [string, number][] = [
      ["Detail level", 14.99],
      ["Detail level", 10.01],
      ["Coarse", 499],
      ["Coarse", -100],
      ["Shadows", -4.99],
      ["Highlights", 4.99],
      ["Halo control", -1000],
      ["Halo control", 999],
      ["Noise bias", 199.95],
      ["Noise bias", 999.9],
    ];
    for (const [label, shown] of typed) {
      act(() => slider(label).onChange(shown));
      expect(width(slider(label).value), `${label} ${shown}`).toBeLessThanOrEqual(5);
    }
  });

  // "+10000", Noise bias typed at its limit, showed as "+1000" at Larger text.
  it("shows every slider at the module's limits within five characters", () => {
    const { slider } = setup();
    const width = (v: number) => (v > 0 ? `+${v}` : String(v)).length;
    for (const label of ["Detail level", "Highlights", "Shadows", "Coarse", "Medium", "Fine", "Halo control", "Noise bias"]) {
      for (const typed of [1e6, -1e6]) {
        act(() => slider(label).onChange(typed));
        expect(width(slider(label).value), `${label} ${typed}`).toBeLessThanOrEqual(5);
      }
    }
  });

  it("lands a typed value on the slider's step, as it shows", () => {
    const { rig, slider } = setup();
    act(() => slider("Coarse").onChange(12.345));
    expect(rig.params()[qualified("coarse")]).toBe(0.12);
    act(() => slider("Shadows").onChange(0.12345));
    expect(rig.params()[qualified("shadows")]).toBe(0.12);
  });

  it("writes only the value as a slider moves, and one undo step on release", () => {
    const { rig, slider } = setup();
    act(() => slider("Fine").onChange(80));
    expect(rig.params()).toEqual({ [qualified("fine")]: 0.8 });
    expect(slider("Fine").value).toBeCloseTo(80, 10);
    act(() => slider("Fine").onCommit?.());
    expect(rig.commits).toEqual(["Contrast & Texture fine"]);
  });

  it("writes the default back when a slider is put back, so the edit reads as unchanged", () => {
    const { rig, slider } = setup();
    act(() => slider("Noise bias").onChange(25));
    act(() => slider("Noise bias").onChange(slider("Noise bias").defaultValue ?? Number.NaN));
    act(() => slider("Detail level").onChange(slider("Detail level").defaultValue ?? Number.NaN));
    expect(rig.params()).toEqual({ [qualified("noiseBias")]: 0.001, [qualified("detailLevel")]: 5 });
  });

  it("tells, on the sliders that only shape the change, that they need a gain", () => {
    const { view, slider } = setup();
    for (const label of ["Detail level", "Halo control", "Noise bias"]) {
      expect(slider(label).title).toMatch(/Does nothing while Coarse, Medium, Fine, Highlights and Shadows are all 0/);
    }
    for (const label of ["Highlights", "Shadows", "Coarse", "Medium", "Fine"]) expect(slider(label).title).toBeUndefined();
    expect(view.container.querySelector("[title]")).toBeNull();
  });
});
