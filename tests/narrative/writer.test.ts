import { expect, it } from "vitest";
import { internalFixtures } from "../../packages/contracts/src/fixtures/internal.js";
import type { StoryContext } from "@xueluo/contracts/internal";
import { calendarFor, describeStoryMoment, storyMoment } from "../../packages/engine/src/domain/calendar.js";
import { buildWriterPrompt, parseWriterDraft, parseWriterOutput, trimWriterSignoff, WriterOutputError } from "../../packages/engine/src/narrative/writer.js";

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
  expect(system).toContain("旁白始终用第二人称「你」");
  expect(system).toContain("同场连写不在段首重报年月时辰");
  expect(system).toContain("就从眼下的事务、物件、脚步和声响接下去");
  expect(system).toContain("不加交代玩家下一步怎么安排的主持人尾句");
  expect(user).not.toContain("以当前农历日期、时刻起笔");
  expect(system).not.toContain("最后一块");
  for (const token of ["scene_moved", "calendar_milestone", "evidence", "events", "turn_preset", "密件知情", "私下心声", "内部图案触发"]) {
    expect(system + user).not.toContain(token);
  }
  expect(user).toContain("从哪里来？");
  expect(user).toContain("守卫抬眼。");
  expect(user).toContain("玩家原输入");
});

it("limits private writer minutes to wait drafts and retains the legacy reader", () => {
  const blocks = [{ kind: "narration", text: "等过一盏茶，门环响了。" }];
  const document = JSON.stringify({ blocks, waited_minutes: 9 });
  expect(parseWriterDraft(document, "wait")).toEqual({ blocks, waited_minutes: 9 });
  expect(() => parseWriterOutput(document)).toThrow(WriterOutputError);
  expect(() => parseWriterDraft(JSON.stringify({ blocks }), "wait")).toThrow("omitted elapsed minutes");
  expect(() => parseWriterDraft(JSON.stringify({ blocks, waited_minutes: 0 }), "wait")).toThrow("omitted elapsed minutes");
  expect(parseWriterDraft(JSON.stringify({
    blocks: [{ kind: "dialogue", text: "等一盏茶再来。" }], waited_minutes: 0,
  }), "wait").waited_minutes).toBe(0);
  expect(() => parseWriterDraft(JSON.stringify({ blocks, waited_minutes: 3.5 }), "wait")).toThrow(WriterOutputError);
  expect(() => parseWriterDraft(JSON.stringify({
    blocks: [{ kind: "narration", text: "等了40分钟。" }], waited_minutes: 40,
  }), "wait")).toThrow("modern elapsed minutes");
  expect(parseWriterDraft(JSON.stringify({ blocks: [{ kind: "narration", text: "等了 3 分钟。" }] }), "wait"))
    .toEqual({ blocks: [{ kind: "narration", text: "等了 3 分钟。" }] });
});

it("removes an attested host signoff only from the trailing narration", () => {
  const signoff = "这一晚接下来怎么过，都由你。";
  const blocks = parseWriterDraft(JSON.stringify({ blocks: [
    { kind: "dialogue", text: signoff },
    { kind: "narration", text: "灯芯爆了一声。" + signoff },
  ] })).blocks;
  trimWriterSignoff(blocks);
  expect(blocks.map(block => block.text)).toEqual([signoff, "灯芯爆了一声。"]);
  blocks.push({ kind: "narration", text: "下一步怎么走，都随你。" });
  trimWriterSignoff(blocks);
  expect(blocks).toHaveLength(2);
  blocks.push({ kind: "narration", text: "纸笔收好，这一晚怎么歇，由你自己定。" });
  trimWriterSignoff(blocks);
  expect(blocks.at(-1)?.text).toBe("纸笔收好。");
  const question = { kind: "narration", text: "她给你让出半步，由你把话说完。" } as const;
  const kept = [question];
  trimWriterSignoff(kept);
  expect(kept).toEqual([question]);
});

it("guides first-night memory and the departure conversation without changing the source excerpt", () => {
  const sleep = buildWriterPrompt({ ...ctx, command: { ...ctx.command, command_type: "player_action",
    payload: { text: "我回房睡到天亮。" },
  } }, material);
  expect(sleep.user).toContain("通过梦里一句话、旧物或醒来还记着的一幕显露");
  expect(sleep.user).toContain("从天光或屋里的动静交代次日清晨");
  const clock = storyMoment(2, 11, 14);
  const face = internalFixtures.S02.initial_state;
  const leaving = buildWriterPrompt({ ...ctx, state: { ...face, location: "pox_temple",
    scene: { ...describeStoryMoment(clock), location_label: "痘神庙" }, calendar: { ...calendarFor(ctx.state), clock },
  },
    command: { ...ctx.command, command_type: "player_action", payload: { text: "我想带你走。" } },
  }, material);
  expect(leaving.user).toContain("她累而自持，话留三分");
  expect(leaving.user).toContain("尚未真正说动时不急着答应同行");
  expect(leaving.user).toContain("守卫抬眼。");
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
