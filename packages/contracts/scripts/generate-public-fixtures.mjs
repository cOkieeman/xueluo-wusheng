import { readFileSync, writeFileSync } from "node:fs";

const source = new URL("../src/fixtures/internal.json", import.meta.url);
const target = new URL("../src/fixtures/public.json", import.meta.url);
const fixtures = JSON.parse(readFileSync(source, "utf8"));
const publicFixtures = Object.fromEntries(Object.entries(fixtures).map(([key, fixture]) => [key, {
  fixture_id: fixture.fixture_id,
  contract_version: fixture.contract_version,
  initial: fixture.initial_public,
  commands: fixture.commands,
  expected: fixture.expected_public,
  allowed_channels: fixture.expected_public.cues.map((cue) => cue.channel),
  forbidden_channels: key === "S03" ? ["character_stage", "cg"] : key === "S02" ? ["cg"] : [],
}]));
const serialized = JSON.stringify(publicFixtures, null, 2) + "\n";
if (process.argv.includes("--check")) {
  if (readFileSync(target, "utf8").replaceAll("\r\n", "\n") !== serialized) {
    throw new Error("Public fixtures must be regenerated from their approved projections");
  }
} else {
  writeFileSync(target, serialized);
}
