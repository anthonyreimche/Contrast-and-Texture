// Contrast & Texture, a Safelight extension (GPL-3.0-or-later).
//
// A port of darktable's contrast & texture (© 2026 the darktable developers):
// scene-referred local contrast in three detail bands, with shadows and
// highlights at the base detail size, over a cascade of exposure-independent
// guided filters. Registers the scene-linear stage (stage.ts) and the Develop
// panel (Panel.tsx), which also edits a mask's in the Masking panel.

import { ContrastTexturePanel, TITLE } from "./Panel";
import { EDIT_KEYS, EXT_ID, qualified, rederivePatch, resetPatch } from "./params";
import { api, initRuntime } from "./rt";
import type { DevelopState, SafelightAPI } from "./safelight";
import { detailStage } from "./stage";

export const PANEL_ID = `${EXT_ID}.panel`;

let unsubscribe: (() => void) | null = null;

function reset(): void {
  const dev = api.stores.useDevelopStore.getState();
  dev.setDynParams(resetPatch());
  void dev.commitEdit("Contrast & Texture reset", { detail: "All settings" });
}

export function activate(host: SafelightAPI): void {
  initRuntime(host);
  host.registerProcessingStage(detailStage());
  host.registerPanel({
    id: PANEL_ID,
    title: TITLE,
    component: ContrastTexturePanel,
    defaultDock: { module: "develop", direction: "right", width: 280 },
    modules: ["develop"],
    onReset: reset,
    mask: { component: ContrastTexturePanel, owns: EDIT_KEYS.map(qualified) },
  });

  unsubscribe?.();
  // A bag holding a value outside the module's limits (an older version stored
  // typed values as they came) is brought within them live, the photo's and
  // each mask's, as the shader reads the bag's values raw.
  unsubscribe = host.stores.useDevelopStore.subscribe((state: DevelopState, prev: DevelopState) => {
    if (state.params.masks !== prev.params.masks) {
      for (const mask of state.params.masks) {
        if (prev.params.masks.some((m) => m.id === mask.id && m.bag === mask.bag)) continue;
        const patch = mask.bag ? rederivePatch(mask.bag) : null;
        if (patch) state.updateMaskBag(mask.id, patch);
      }
    }
    if (state.paramBag === prev.paramBag) return;
    const patch = rederivePatch(state.paramBag);
    if (patch) state.setDynParams(patch);
  });
}

/** The host sweeps the stage and the panel after every deactivate. */
export function deactivate(): void {
  unsubscribe?.();
  unsubscribe = null;
}
