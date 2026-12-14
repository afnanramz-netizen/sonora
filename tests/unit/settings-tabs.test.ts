import { describe, expect, it } from "vitest";

import { parseSettingsTab } from "@/features/settings/tabs";

describe("the settings tab named in a link", () => {
  it("opens the named tab", () => {
    for (const tab of ["appearance", "notifications", "audio", "privacy", "profile"]) expect(parseSettingsTab(tab)).toBe(tab);
    expect(parseSettingsTab("account")).toBe("account");
  });
  it("opens Account for anything else", () => {
    for (const value of [undefined, null, "", "Notifications", "nonsense", "../../etc", "notifications "]) expect(parseSettingsTab(value as string | null | undefined)).toBe("account");
  });
});
