import { expect, it } from "vitest";
import { internalFixtures } from "../../packages/contracts/src/fixtures/internal.js";
import type { StoryContext } from "@xueluo/contracts/internal";
import { buildWriterPrompt, parseWriterOutput, WriterOutputError } from "../../packages/engine/src/narrative/writer.js";

const gate = internalFixtures.S01;
const ctx: StoryContext = {
  campaign_id: "gate", branch_id: "first", turn_id: "exam", generation_attempt_id: "attempt", state_version: 0,
  session_revision: 0, story_version: "v20.0", state: gate.initial_state, history: [],
  command: { ...gate.commands[0]!, command_type: "player_action", payload: { text: "我往官差那里走。" } },
};
const material = { history: [{ kind: "player_action", text: "刚回答过来处。" }], excerpts: [
  { ref: "现场章节", text: "守卫抬眼。" }, { ref: "人物与图#cg07", text: "内部图案触发" },
] };

it("supplies visible story material and a stop without forwarding event or presentation forms", () => {
  const { system, user } = buildWriterPrompt({ ...ctx, state: { ...ctx.state,
    knowledge: { priv: ["密件知情"] }, reflection: ["私下心声"],
    response_point: { type: "npc_question_pending", question: "从哪里来？" },
  } }, material);
  expect(system.startsWith("【正文生成】")).toBe(true);
  expect(system).toContain("可留风雪、静候或眼前神态");
  expect(system).not.toContain("最后一块");
  for (const token of ["scene_moved", "calendar_milestone", "evidence", "events", "turn_preset", "密件知情", "私下心声", "内部图案触发"]) {
    expect(system + user).not.toContain(token);
  }
  expect(user).toContain("从哪里来？");
  expect(user).toContain("守卫抬眼。");
  expect(user).toContain("玩家原输入");
});

it("accepts only the requested block kind and preserves direct text", () => {
  const text = "守卫低下头。\n案头纸响。";
  expect(parseWriterOutput(JSON.stringify({ blocks: [{ kind: "narration", text, speaker: null }] }))).toEqual([
    { kind: "narration", text },
  ]);
  const ooc = JSON.stringify({ blocks: [{ kind: "ooc_answer", text: "尚未核实。" }] });
  expect(parseWriterOutput(ooc, "ooc")).toEqual([{ kind: "ooc_answer", text: "尚未核实。" }]);
  expect(() => parseWriterOutput(ooc)).toThrow(WriterOutputError);
});

it.each([
  { blocks: [{ kind: "narration", text: "风来。" }], events: [] },
  { blocks: [{ kind: "narration", text: "风来。" }], decision: null },
  { blocks: [{ kind: "narration", text: "风来。" }], presentation: null },
  { blocks: [{ kind: "dialogue", speaker: "player", text: "我来。" }] },
  { blocks: [{ kind: "narration", text: "  " }] },
  { blocks: [{ kind: "narration", text: "<em>风来。</em>" }] },
])("rejects form fields and non-writer blocks before extraction", output => {
  expect(() => parseWriterOutput(JSON.stringify(output))).toThrow(/^writer schema:/u);
});
