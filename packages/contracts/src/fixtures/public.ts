import { z } from "zod";
import { CONTRACT_VERSION, ChannelSchema, PlayerCommandSchema, PlayerSnapshotSchema } from "../public.js";
import input from "./public.json";

export const PublicFixtureSchema = z.strictObject({
  fixture_id: z.enum(["S01", "S02", "S03", "S04"]),
  contract_version: z.literal(CONTRACT_VERSION),
  initial: PlayerSnapshotSchema, commands: z.array(PlayerCommandSchema), expected: PlayerSnapshotSchema,
  allowed_channels: z.array(ChannelSchema), forbidden_channels: z.array(ChannelSchema),
});
export const publicFixtures = {
  S01: PublicFixtureSchema.parse(input.S01),
  S02: PublicFixtureSchema.parse(input.S02),
  S03: PublicFixtureSchema.parse(input.S03),
  S04: PublicFixtureSchema.parse(input.S04),
};
