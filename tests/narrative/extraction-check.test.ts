import { expect, it } from "vitest";
import { STORY_VERSION } from "@xueluo/contracts";
import type { NarrativeProposal, StoryContext } from "@xueluo/contracts/internal";
import { openingState } from "../../packages/engine/src/domain/reducer.js";
import { missingTeachingDecision } from "../../packages/engine/src/narrative/extraction-check.js";
import { buildTurnPreset } from "../../packages/engine/src/narrative/turn-preset.js";

const state = { ...openingState(), intro_pending: false };
const draft: NarrativeProposal = { blocks: [{ kind: "narration", text: "两人的说话声隔在另一层风里。" }],
  events: [], sources: [], response_point: { type: "free_action" } };

function context(text: string): StoryContext {
  return {
    campaign_id: "test", branch_id: "main", turn_id: "turn", generation_attempt_id: "attempt", state_version: 0,
    session_revision: 0, story_version: STORY_VERSION, state, history: [],
    command: { campaign_id: "test", branch_id: "main", operation_id: "operation", expected_state_version: 0,
      expected_session_revision: 0, command_type: "player_action", payload: { text } },
  };
}

it.each(["我侧耳细听前面两个人说什么。", "我想听清他们说话。", "我想偷听。"])(
  "recognizes an omitted teaching decision from the preset for %s without interpreting prose", text => {
  const ctx = context(text);
  const preset = buildTurnPreset(ctx);
  expect(missingTeachingDecision(draft, ctx, preset)?.reason).toContain("missed gate eavesdropping decision");
  expect(missingTeachingDecision({ ...draft, decision: { kind: "gate_eavesdropping", action_summary: "细听",
    difficulty_dc: 10, specialty_key: "cunning", success_stakes: "听清", failure_stakes: "没听清" } }, ctx, preset)).toBeUndefined();
});

it.each(["往官差那里走。", "我上前听他说什么。", "我细听守卫刚才说什么。", "我不想偷听。"])(
  "does not infer a tutorial or other missing events when the player says %s", text => {
  const ctx = context(text);
  const proposal: NarrativeProposal = { ...draft, blocks: [{ kind: "narration", text: "官差问过姓名，板车到观察院了。" }] };
  expect(missingTeachingDecision(proposal, ctx, buildTurnPreset(ctx))).toBeUndefined();
});
