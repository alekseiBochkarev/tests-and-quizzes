import { describe, expect, it } from "vitest";

import { isDraftLegalVersion } from "@/lib/legal";

describe("юридические версии (ACC-04)", () => {
  it("распознаёт черновик по слову draft в версии", () => {
    expect(isDraftLegalVersion("2026-11-09-draft")).toBe(true);
    expect(isDraftLegalVersion("2026-12-19-DRAFT")).toBe(true);
  });

  it("утверждённая версия не считается черновиком", () => {
    expect(isDraftLegalVersion("2026-12-19")).toBe(false);
    expect(isDraftLegalVersion("1.0")).toBe(false);
  });
});
