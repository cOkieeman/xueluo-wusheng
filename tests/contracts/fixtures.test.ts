import { describe, expect, it } from "vitest";

import { CONTRACT_VERSION } from "@xueluo/contracts";
import { publicFixtures, PublicFixtureSchema } from "@xueluo/contracts/fixtures";
import { InternalFixtureSchema } from "@xueluo/contracts/internal";
import { internalFixtures } from "../../packages/contracts/src/fixtures/internal.js";

describe("C02 fixed fixture boundaries", () => {
  it.each(["S01", "S02", "S03", "S04"] as const)(
    "checks %s against the canonical public view without exposing internal state",
    (id) => {
      const internal = InternalFixtureSchema.parse(internalFixtures[id]);
      const published = PublicFixtureSchema.parse(publicFixtures[id]);

      expect(published.contract_version).toBe(CONTRACT_VERSION);
      expect(published.initial).toEqual(internal.initial_public);
      expect(published.commands).toEqual(internal.commands);
      expect(published.expected).toEqual(internal.expected_public);
      expect(internal.source_refs.length).toBeGreaterThan(0);
      expect(internal.acceptance.length).toBeGreaterThan(0);

      for (const field of ["initial_state", "proposals", "expected_events", "reflection", "api_key"]) {
        expect(PublicFixtureSchema.safeParse({ ...published, [field]: "PRIVATE_SENTINEL" }).success).toBe(false);
        expect(JSON.stringify(published)).not.toContain(`"${field}"`);
      }
      const cueChannels = published.expected.cues.map(({ channel }) => channel);
      expect(cueChannels.every((channel) => published.allowed_channels.includes(channel))).toBe(true);
      expect(cueChannels.some((channel) => published.forbidden_channels.includes(channel))).toBe(false);
    },
  );

  it("marks the unrecognized voice as a synthetic privacy case", () => {
    expect(internalFixtures.S03.source_kind).toBe("synthetic");
    expect(internalFixtures.S03.initial_state.identity_known).toBe(false);
    expect(publicFixtures.S03.expected.latest_blocks.some((block) =>
      block.speaker?.identity_confirmed === false,
    )).toBe(true);
  });
});
