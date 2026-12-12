// Contrast & Texture in the interface's language (Safelight 3.2.11, #326). Its
// text is keyed by the English: the panel reads it through api.i18n, and the
// panel's registered title Safelight translates under the same key. Every
// locale file translates every key the extension shows.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { activate, deactivate } from "../src/index";
import { ContrastTexturePanel } from "../src/Panel";
import { React } from "../src/rt";
import manifest from "../safelight.json";
import { fakeApi } from "./support/fake-api";

const LOCALES = join(dirname(fileURLToPath(import.meta.url)), "..", "locales");
const locale = (code: string): Record<string, string> =>
  JSON.parse(readFileSync(join(LOCALES, `${code}.json`), "utf8"));
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

afterEach(() => {
  cleanup();
  deactivate();
});

/** Every key Contrast & Texture shows: what it registers, and what its panel
 *  asks for in the dock and in a mask. */
function shownKeys(): Set<string> {
  const keys = new Set<string>();
  for (const maskId of [null, "m1"]) {
    const rig = fakeApi({}, maskId);
    activate(rig.api);
    for (const p of rig.panels) keys.add(p.title);
    render(<ContrastTexturePanel />);
    cleanup();
    deactivate();
    for (const k of rig.asked) keys.add(k);
  }
  keys.add(manifest.name);
  return keys;
}

describe("Contrast & Texture in other languages", () => {
  it("declares the languages it ships, and needs the Safelight that reads them", () => {
    const files = readdirSync(LOCALES).map((f) => f.replace(/\.json$/, "")).sort();
    expect([...manifest.languages.available].sort()).toEqual(files);
    expect(manifest.minAppVersion).toBe("3.2.11");
  });

  it("translates every key it shows, in every language, with the same placeholders", () => {
    const keys = [...shownKeys()].sort();
    for (const code of manifest.languages.available) {
      const table = locale(code);
      expect(keys.filter((k) => !(k in table)), `${code} is missing`).toEqual([]);
      expect(Object.keys(table).filter((k) => !keys.includes(k)), `${code} has unused`).toEqual([]);
      for (const k of keys) expect(placeholders(table[k]), `${code} ${k}`).toEqual(placeholders(k));
    }
  });

  it("labels its panel, sliders, groups and tooltips in the language in use, keeping its open state under the English", () => {
    const fr = locale("fr");
    const rig = fakeApi({}, null, { language: "fr", messages: fr });
    activate(rig.api);
    const { container } = render(<ContrastTexturePanel />);
    expect(container.firstElementChild?.getAttribute("data-panel")).toBe(fr["Contrast & Texture"]);
    expect(container.firstElementChild?.getAttribute("data-panel-id")).toBe("Contrast & Texture");
    const sliders = rig.sliders(container);
    expect(sliders.map((s) => s.label)).toContain(fr["Detail level"]);
    expect(sliders.map((s) => s.label)).not.toContain("Detail level");
    const tip = Object.keys(fr).find((k) => k.startsWith("The size of detail")) ?? "";
    expect(sliders[0].title).toBe(fr[tip]);
    expect([...container.querySelectorAll("h3")].map((h) => h.textContent)).toEqual([fr["Local contrast"], fr.Filter]);
  });

  it("keeps Undo's step names in English", () => {
    const de = locale("de");
    const rig = fakeApi({}, null, { language: "de", messages: de });
    activate(rig.api);
    const { container } = render(<ContrastTexturePanel />);
    const fine = rig.sliders(container).find((s) => s.label === de.Fine);
    act(() => fine?.onChange(40));
    act(() => fine?.onCommit?.());
    expect(rig.commits).toEqual(["Contrast & Texture fine"]);
  });
});
