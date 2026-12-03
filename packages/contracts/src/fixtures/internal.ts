import { InternalFixtureSchema } from "../internal.js";
import type { InternalFixture } from "../internal.js";
import input from "./internal.json";

export const internalFixtures = {
  S01: InternalFixtureSchema.parse(input.S01),
  S02: InternalFixtureSchema.parse(input.S02),
  S03: InternalFixtureSchema.parse(input.S03),
  S04: InternalFixtureSchema.parse(input.S04),
} satisfies Record<string, InternalFixture>;
