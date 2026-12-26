import { describe, expect, it } from "vitest";
// @ts-expect-error -- plain ESM script without type declarations
import { assertStagingTarget, PRODUCTION_REF, STAGING_REF } from "../../../scripts/staging-sync.mjs";

const staging = { ref: STAGING_REF, name: "DebateOwl Staging" };
const production = { ref: PRODUCTION_REF, name: "DebateOwl" };

describe("staging sync target guard", () => {
  it("accepts the staging project by its ref, whatever it is named", () => {
    expect(assertStagingTarget([production, staging], {})).toBe(staging);
    for (const name of ["debate-trainer-staging", "DebateOwl Staging", "Renamed again"]) {
      expect(() => assertStagingTarget([production, { ref: STAGING_REF, name }], {})).not.toThrow();
    }
    // Older CLI output has only `id`.
    expect(() => assertStagingTarget([{ id: STAGING_REF, name: "DebateOwl Staging" }], {})).not.toThrow();
  });

  it("refuses when SUPABASE_PROJECT_ID points anywhere else", () => {
    expect(() => assertStagingTarget([production, staging], { SUPABASE_PROJECT_ID: PRODUCTION_REF }))
      .toThrow(/only targets staging/);
  });

  it("refuses when SUPABASE_PROJECT_ID is set to production even if staging is visible", () => {
    expect(() => assertStagingTarget([staging], { SUPABASE_PROJECT_ID: ` ${PRODUCTION_REF} ` })).toThrow(/only targets staging/);
    expect(() => assertStagingTarget([staging], { SUPABASE_PROJECT_ID: STAGING_REF })).not.toThrow();
  });

  it("refuses when the account cannot see the staging ref, even if a project is named like staging", () => {
    expect(() => assertStagingTarget([production], {})).toThrow(/cannot see/);
    expect(() => assertStagingTarget([{ ref: PRODUCTION_REF, name: "DebateOwl Staging" }], {})).toThrow(/cannot see/);
  });
});
