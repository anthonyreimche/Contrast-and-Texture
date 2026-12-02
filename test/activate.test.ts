import { describe, expect, it } from "vitest";
import { PANEL_ID, activate, deactivate } from "../src/index";
import { EDIT_KEYS, STAGE_ID, qualified } from "../src/params";
import { fakeApi } from "./support/fake-api";

describe("activate", () => {
  it("registers the stage and a panel that also edits masks, owning the edit's keys", () => {
    const rig = fakeApi();
    activate(rig.api);
    expect(rig.stages.map((s) => s.id)).toEqual([STAGE_ID]);
    expect(rig.panels.map((p) => p.id)).toEqual([PANEL_ID]);
    expect(rig.panels[0].mask?.owns).toEqual(EDIT_KEYS.map(qualified));
    deactivate();
  });

  it("brings a pasted value outside the module's limits within them, and stores no draw count", () => {
    const rig = fakeApi();
    activate(rig.api);
    rig.replace({ [qualified("coarse")]: 9, [qualified("detailLevel")]: 3 });
    expect(rig.params()).toEqual({ [qualified("coarse")]: 5, [qualified("detailLevel")]: 3 });
    deactivate();
  });

  it("brings a mask's within them", () => {
    const rig = fakeApi();
    activate(rig.api);
    rig.setMasks([{ id: "m1", bag: { [qualified("fine")]: -4 } }]);
    expect(rig.maskBag("m1")).toEqual({ [qualified("fine")]: -1 });
    deactivate();
  });

  it("stops once deactivated", () => {
    const rig = fakeApi();
    activate(rig.api);
    deactivate();
    rig.replace({ [qualified("coarse")]: 9 });
    expect(rig.params()[qualified("coarse")]).toBe(9);
  });
});
