import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { internalFixtures } from "../../packages/contracts/src/fixtures/internal.js";
import { WorldEventSchema, type StoryContext } from "@xueluo/contracts/internal";
import { buildStoryContext, createFixedNarrator, validateProposal } from "../../packages/engine/src/narrative/index.js";
import { buildTurnPreset } from "../../packages/engine/src/narrative/turn-preset.js";
import { charactersPath, createStoryIndex, manualPath, originalPath, sourceInventory, storyVersion } from "../../packages/engine/src/retrieval/index.js";
import { eventChapters, locationChapters } from "../../packages/engine/src/retrieval/scene-chapters.js";
import { npcGuidance } from "../../packages/engine/src/retrieval/story-guidance.js";
import { calendarFor, storyMoment } from "../../packages/engine/src/domain/calendar.js";

const root = resolve("哀鸿·雪落无声_v20.0");
const readText = (p: string) => readFile(resolve(root, p), "utf8");
function context(fixture: keyof typeof internalFixtures): StoryContext {
  const f = internalFixtures[fixture];
  return { story_version: storyVersion, campaign_id: "test", branch_id: "main", turn_id: "t", generation_attempt_id: "g",
    state_version: 0, session_revision: 0, state: f.initial_state, command: f.commands[0]!, history: [] };
}

describe("v20.0 author materials", () => {
  it("verifies all 10 expanded files byte-for-byte", async () => {
    const index = createStoryIndex({ readText, readBytes: p => readFile(resolve(root, p)) });
    expect(await index.verifySourceFiles()).toEqual(sourceInventory.map(s => ({ path: s.path, matches: true })));
  });
  it("loads verbatim public intro and source-order opening without reading the corpus", async () => {
    const track = vi.fn(readText);
    const index = createStoryIndex({ readText: track });
    const { intro, narration } = await index.opening();
    const manual = await readText(manualPath);
    const source = manual.split(/### 固定导语\s*\r?\n/)[1]!.split(/\r?\n## 1\. 先读哪些/)[0]!.trim();
    expect(intro).toBe(source.split(/\r?\n/).map(s => s.replace(/^> ?/, "").replace(/^## /, "").replace(/\*\*/g, "")).join("\n"));
    const order = ["二月初十","狮驼国","四年","扬州十日记","发热","查验桌","你想怎么做？"].map(word => narration.indexOf(word));
    expect(order[0]).toBeGreaterThan(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).not.toHaveBeenCalledWith(originalPath);
  });
  it("retains section references and retrieves neighboring entries including a chunk boundary", async () => {
    const index = createStoryIndex({ readText });
    expect(await index.section(manualPath,"第三段 偷听教学")).toMatchObject({ line: 855, title: "第三段 偷听教学" });
    const entries = await index.originalEntry(1200);
    expect(entries.map(r => [r.id,r.chunk])).toEqual([[1199,"chunk-001"],[1200,"chunk-001"],[1201,"chunk-002"]]);
    expect(entries[1]!.text).not.toContain('<a id=');
    expect((await index.originalEntry(117621)).at(-1)?.id).toBe(117621);
    expect(await index.searchOriginal("麦穗",1)).toEqual([{ id: 4, chunk: "chunk-001" }]);
  });
  it("loads only relevant GM sections and keeps trace free of private text", async () => {
    const track = vi.fn(readText);
    const index = createStoryIndex({ readText: track });
    const ctx = context("S02");
    ctx.state = { ...ctx.state, reflection: ["隔离测试的私有角色推测"] };
    ctx.history = [{ block_id: "shown", turn_id: "t", candidate_id: "c", kind: "narration", seq: 0,
      text: "玩家公屏的上一句。" }];
    const { trace, writer, extractor } = await buildStoryContext(index, ctx);
    expect(track).not.toHaveBeenCalledWith(originalPath);
    expect(writer.user).toContain("当条ai主持人回复就收在那里");
    expect(writer.user).toContain("玩家公屏的上一句");
    expect(trace.sources.some(s => s.ref.includes("接续实际对话"))).toBe(true);
    expect(JSON.stringify(trace)).not.toContain("当条ai主持人回复就收在那里");
    expect(extractor.context.source_refs).toEqual(trace.sources.map(source => source.ref));
    expect(JSON.stringify(extractor.context)).not.toMatch(/当条ai主持人回复就收在那里|玩家公屏的上一句|隔离测试的私有角色推测/u);
    expect(JSON.parse(writer.user).幕后人物记忆).toMatchObject({ 她的心境: ["隔离测试的私有角色推测"] });
  });
  it("keeps the full standing prefix byte-identical when the same scene gains history and a turn-specific source", async () => {
    const index = createStoryIndex({ readText });
    const first = context("S02");
    first.state = { ...first.state, relationships: "offered",
      calendar: { ...calendarFor(first.state), clock: storyMoment(2, 11, 14) } };
    first.command = { ...first.command, command_type: "player_action", payload: { text: "我听她说。" } };
    first.history = [{ block_id: "one", turn_id: "t", candidate_id: "c", kind: "narration", seq: 0, text: "她把茶碗搁下。" }];
    const second: StoryContext = {
      ...first,
      state: { ...first.state, calendar: { ...calendarFor(first.state), clock: storyMoment(2, 11, 14.5) } },
      history: [...first.history, { ...first.history[0]!, block_id: "two", seq: 1, text: "门外有一声咳嗽。" }],
      command: { ...first.command, command_type: "player_action", payload: { text: "我记得你为我送粥。" } },
    };
    const a = await buildStoryContext(index, first);
    const b = await buildStoryContext(index, second);
    expect(Buffer.from(b.writer.system)).toEqual(Buffer.from(a.writer.system));
    expect(a.writer.system.length).toBeGreaterThan(11_000);
    const cutoff = a.writer.user.indexOf('],"当前场景"');
    expect(cutoff).toBeGreaterThan(4096);
    expect(Buffer.from(b.writer.user).subarray(0, Buffer.byteLength(a.writer.user.slice(0, cutoff))))
      .toEqual(Buffer.from(a.writer.user.slice(0, cutoff)));
    const newer = JSON.parse(b.writer.user);
    expect(newer.当前场景.时刻).toBe("14:30");
    expect(Object.keys(newer).at(-1)).toBe("本轮输入");
    expect(newer.本轮参考).toEqual(expect.arrayContaining([expect.objectContaining({ 篇目: expect.stringContaining("四 R1") })]));
    expect(b.extractor.system).toBe(a.extractor.system);
    const ooc = await buildStoryContext(index, { ...second,
      command: { ...second.command, command_type: "ooc_question", payload: { text: "附近能看见什么？" } },
    });
    expect(ooc.writer.system).not.toContain("常驻原稿指导");
    expect(ooc.writer.system.length).toBeLessThan(2048);
    expect(ooc.trace.sources).toEqual([]);
  });
  it("counts standing system materials toward the total prompt limit", async () => {
    const index = createStoryIndex({ readText });
    const section = index.section.bind(index);
    vi.spyOn(index, "section").mockImplementation(async (path, name) => {
      const source = await section(path, name);
      return name.startsWith("1.6 ") ? { ...source, text: "甲".repeat(96_000) } : source;
    });
    await expect(buildStoryContext(index, context("S01"))).rejects.toMatchObject({
      code: "GENERATION_FAILED", internalReason: "narrative request exceeds context size limit",
    });
  });
  it("loads the author's full R1 question on a relevant memory and retains a pending real question", async () => {
    const ctx = context("S02");
    ctx.command = { ...ctx.command, command_type: "player_action", payload: { text:"我记得你为我送粥。" } };
    ctx.state = { ...ctx.state, response_point: { type:"npc_question_pending", question:"你还记得那天吗？" } };
    const prompt = await buildStoryContext(createStoryIndex({ readText }),ctx);
    expect(prompt.writer.user).toContain("那你也记得，那时你怎样待我的吗？");
    expect(prompt.writer.user).toContain("你还记得那天吗？");
    expect(prompt.trace.sources.some(s => s.ref.endsWith("四 R1 知宥表明自己想起了她"))).toBe(true);
  });
  it("resolves every hard-coded chapter against v20.0, including simultaneous retrieval conditions", async () => {
    const index = createStoryIndex({ readText });
    const lookup = vi.spyOn(index, "section");
    const gate = context("S01");
    gate.command = { ...gate.command, command_type: "ooc_question", payload: { text: "偷听要如何判定？请查原作条目 #112919。" } };
    await buildStoryContext(index, gate);
    expect(lookup.mock.calls).toEqual([[manualPath, "2.2 一颗骰子，两种结果"]]);

    const talk = context("S02");
    talk.command = { ...talk.command, command_type: "player_action", payload: {
      text: "我记得你为我送粥，我喜欢你。我盼你停手，想和你一起活下去。我觉得你本来就值得敬重。这需要判定吗？",
    } };
    const courtyard = [
      [manualPath, "1.1 玩家授权与NPC行动"], [manualPath, "1.2 事实与知识"],
      [manualPath, "1.6 每个人都在过自己的日子（**而他们会防着你**）"],
      ...npcGuidance.map(title => [charactersPath, title]),
      [manualPath, "2.3 难度怎么定，什么时候才掷"], [manualPath, "2.2 一颗骰子，两种结果"],
      [manualPath, "4.2 林翩翩"], [charactersPath, "一 1649年的起点"], [charactersPath, "二 判断这句话触到哪里"],
      [charactersPath, "三 从她眼下的心情接话"], [charactersPath, "ref-continuity"],
      [charactersPath, "五、林翩翩：把实时变化写成眼前的人"],
      [manualPath, "6.2 人物意愿与外部可行性"], [manualPath, "6.3 关键交谈怎样继续"],
      [charactersPath, "ref-r1"], [charactersPath, "ref-r2"],
      [charactersPath, "ref-r4"], [charactersPath, "ref-r42"],
      [charactersPath, "ref-r6"],
    ];
    lookup.mockClear();
    const visible = await buildStoryContext(index, talk);
    expect(lookup.mock.calls).toEqual([...courtyard, ...locationChapters.courtyard.map(title => [manualPath, title]), [manualPath, "cg"]]);
    expect(visible.trace.sources.map(s => s.ref)).toContain(manualPath + "#cg06");

    lookup.mockClear();
    talk.state = { ...talk.state, location: "courtyard_outer_wall", visibility: "behind_wall" };
    const hidden = await buildStoryContext(index, talk);
    expect(lookup.mock.calls).toEqual([...courtyard, ...locationChapters.courtyard_outer_wall.map(title => [manualPath, title])]);
    expect(hidden.trace.sources.map(s => s.ref)).not.toContain(manualPath + "#cg06");
  });

  it("loads phased v20.0 Reflection sub-sections (R4.1–R4.4, R6, and reconciliation) by story stage", async () => {
    const index = createStoryIndex({ readText });
    const makeCtx = (calendarOverrides: Partial<ReturnType<typeof calendarFor>>, ending?: StoryContext["state"]["ending"]) => {
      const base = context("S02");
      base.command = { ...base.command, command_type: "player_action", payload: { text: "我带你走，一起活下去。" } };
      base.state = { ...base.state, calendar: { ...calendarFor(base.state), ...calendarOverrides }, ending };
      return base;
    };

    const preAction = await buildStoryContext(index, makeCtx({ clock: storyMoment(2, 14, 14), milestones: {} }));
    expect(preAction.trace.sources.some(s => s.ref.includes("R4.1") && !s.truncated)).toBe(true);
    expect(preAction.writer.user).toContain("她终于听见了");

    const waitingNews = await buildStoryContext(index, makeCtx({
      clock: storyMoment(2, 20, 14),
      milestones: { pianpian_original_action_completed: storyMoment(2, 15, 20) },
    }));
    expect(waitingNews.trace.sources.some(s => s.ref.includes("R4.2") && !s.truncated)).toBe(true);

    const heardIllness = await buildStoryContext(index, makeCtx({
      clock: storyMoment(3, 8, 14),
      milestones: { pianpian_original_action_completed: storyMoment(2, 15, 20), doduo_onset: storyMoment(3, 6, 8) },
    }));
    expect(heardIllness.trace.sources.some(s => s.ref.includes("R4.3") && !s.truncated)).toBe(true);

    const tightened = await buildStoryContext(index, makeCtx({
      clock: storyMoment(3, 14, 14),
      milestones: {
        pianpian_original_action_completed: storyMoment(2, 15, 20),
        doduo_onset: storyMoment(3, 6, 8),
        courtyard_rules_enforced: storyMoment(3, 14, 7),
      },
    }));
    expect(tightened.trace.sources.some(s => s.ref.includes("R4.4") && !s.truncated)).toBe(true);

    const reconcile = await buildStoryContext(index, makeCtx({ clock: storyMoment(3, 20, 14), milestones: {} }, {
      health: "risk_resolved", left_estate: true, departed_via: "gate", together: true, zhiyou_alive: true,
      duoduo: "illness", duoduo_news_known: true, closure_ready: true, safe_reunion: true,
      reconciliation: "unspoken", reconciliation_notes: [], outcome: "HE", phase: "reconciliation",
    }));
    expect(reconcile.trace.sources.some(s => s.ref.includes("十一 融化坚冰与和解") && !s.truncated)).toBe(true);
    expect(reconcile.trace.sources.some(s => s.ref.includes("十 生命力逐渐回来后的简要提示") && !s.truncated)).toBe(true);

    const oldLin = context("S02");
    oldLin.command = { ...oldLin.command, command_type: "player_action", payload: { text: "我去火德观找老林头问问香囊的事。" } };
    const linPrompt = await buildStoryContext(index, oldLin);
    expect(linPrompt.trace.sources.some(s => s.ref.includes("老林头运行附件") && !s.truncated)).toBe(true);
  });
  it.each([
    "我强装镇定，支撑自己没有发热的迹象，往官差那里走",
    "我走向当差。",
    "我照实回答查问。",
    "我站到桌边。",
    "我到了门洞。",
    "队伍排到我了。",
    "轮到我了。",
    "我继续受查。",
    "我上前。",
  ])("retrieves the gate checkpoint for the natural action %s", async (text) => {
    const track = vi.fn(readText);
    const ctx = context("S01");
    ctx.command = { ...ctx.command, command_type: "player_action", payload: { text } };
    const prompt = await buildStoryContext(createStoryIndex({ readText: track }), ctx);
    const gateRef = manualPath + "#" + eventChapters.gate;
    expect(prompt.trace.sources.map(({ ref }) => ref)).toContain(gateRef);
    expect(prompt.writer.user).toContain("需要问名字或来历，直接把问话交给知宥答");
    expect(prompt.trace.sources.map(({ ref }) => ref)).not.toContain(manualPath + "#5.2 转送、观察与城中住宿");
    expect(track).not.toHaveBeenCalledWith(originalPath);
    expect(track).toHaveBeenCalledWith(charactersPath);
    expect(prompt.trace.sources.map(({ ref }) => ref)).not.toContain(charactersPath + "#一 1649年的起点");
  });

  it("retains the gate source while answering and provides exact transfer events on authorized movement", async () => {
    const ctx = context("S01");
    ctx.state = { ...ctx.state, response_point: { type: "npc_question_pending", question: "路上发热没有？" } };
    ctx.command = { ...ctx.command, command_type: "player_action", payload: { text: "方，方知宥。秀才。路上冻的。" } };
    const index = createStoryIndex({ readText });
    const reply = await buildStoryContext(index, ctx);
    expect(reply.trace.sources.map(s => s.ref)).toContain(manualPath + "#" + eventChapters.gate);
    expect(reply.extractor.context.turn_preset).toMatchObject({ scene_contacts: [] });
    expect(reply.extractor.context.turn_preset).not.toHaveProperty("eavesdropping_decision");

    ctx.command = { ...ctx.command, payload: { text: "我同意转送，跟车夫去观察院。" } };
    const transfer = await buildStoryContext(index, ctx);
    expect(transfer.trace.sources.map(s => s.ref)).toEqual(expect.arrayContaining([
      manualPath + "#板车行到庙门", manualPath + "#抵达与值守",
    ]));
    const options = transfer.extractor.context.turn_preset.scene_moves;
    expect(options).toContainEqual({ type: "scene_moved", location: "observation_ward", method: "observation_transfer" });
    expect(options).not.toContainEqual({ type: "scene_moved", location: "courtyard", method: "courtyard_authorized" });
    for (const event of options) expect(WorldEventSchema.safeParse(event).success).toBe(true);
  });

  it("uses compact gate instructions and sends late rules only where the current scene can use them", async () => {
    const index = createStoryIndex({ readText });
    const gate = context("S01");
    gate.command = { ...gate.command, command_type: "player_action", payload: { text: "我走到官差面前。" } };
    const opening = await buildStoryContext(index, gate);
    expect(opening.extractor.system).toContain("scene_moves");
    expect(opening.extractor.system).toContain("action_time_limit_minutes");
    expect(opening.extractor.context.action_time_limit_minutes).toBe(1440);
    const openingContext = opening.extractor.context;
    expect(openingContext.calendar).toMatchObject({ clock: expect.any(Object), scene_locations: { yongding_gate: "永定门外" } });
    expect(openingContext.calendar).not.toHaveProperty("milestone_ids");
    expect(openingContext).not.toHaveProperty("ending");
    for (const lateRule of ["gate_eavesdropping", "inquiry_verified", "sachet_transfer", "pianpian_departed", "pianpian_expression"]) {
      expect(opening.extractor.system).not.toContain(lateRule);
    }
    expect(opening.writer.system + opening.writer.user).not.toMatch(/events|scene_moved|calendar_milestone|turn_preset|evidence_from_block/u);

    gate.command = { ...gate.command, payload: { text: "我侧耳细听前面两人说话。" } };
    expect((await buildStoryContext(index, gate)).extractor.system).toContain("gate_eavesdropping");

    const court = context("S02");
    court.command = { ...court.command, command_type: "player_action", payload: { text: "我去院门边问问她。" } };
    court.state = { ...court.state, calendar: { ...calendarFor(court.state), clock: storyMoment(3, 13, 14),
      milestones: { doduo_onset: storyMoment(3, 6, 8) } } };
    const later = await buildStoryContext(index, court);
    expect(later.extractor.context).toHaveProperty("ending");
    for (const relevant of ["scene_contact", "inquiry_verified", "sachet_transfer", "pianpian_departed"]) {
      expect(later.extractor.system).toContain(relevant);
    }
  });

  it("omits offstage appearance, movement and tutorial options when the command or state cannot support them", () => {
    const ctx = context("S03");
    ctx.command = { ...ctx.command, command_type: "continue_narration", payload: {} };
    expect(buildTurnPreset(ctx)).toMatchObject({ scene_moves: [] });
    expect(buildTurnPreset(ctx)).not.toHaveProperty("eavesdropping_decision");
    expect(buildTurnPreset(ctx).scene_contacts).not.toContainEqual({ type: "scene_contact", mode: "face_to_face" });

    const gate = context("S01");
    gate.command = { ...gate.command, command_type: "player_action", payload: { text: "我侧耳细听前面两人说话。" } };
    expect(buildTurnPreset(gate)).toHaveProperty("eavesdropping_decision", {
      kind: "gate_eavesdropping", difficulty_dc: 10, specialty_key: "cunning",
    });
  });

  it.each([
    { fixture: "S02", text: "我强装镇定，支撑自己没有发热的迹象，往官差那里走" },
    { fixture: "S01", text: "我侧耳听听前面两人说话。" },
  ] as const)("keeps the gate checkpoint out of unrelated prompts ($fixture)", async ({ fixture, text }) => {
    const track = vi.fn(readText);
    const ctx = context(fixture);
    ctx.command = { ...ctx.command, command_type: "player_action", payload: { text } };
    const prompt = await buildStoryContext(createStoryIndex({ readText: track }), ctx);
    expect(prompt.trace.sources.map(({ ref }) => ref)).not.toContain(manualPath + "#" + eventChapters.gate);
    expect(prompt.writer.user).not.toContain("需要问名字或来历，直接把问话交给知宥答");
    expect(track).not.toHaveBeenCalledWith(originalPath);
  });
  it("resolves every dynamic location and event section from the unmodified source", async () => {
    const index = createStoryIndex({ readText });
    const titles = new Set([...Object.values(eventChapters), ...Object.values(locationChapters).flat()]);
    for (const title of titles) {
      const chapter = await index.section(manualPath, title);
      expect(chapter.title).toBe(title);
      expect(chapter.text.length).toBeGreaterThan(title.length);
    }
  });
  it("switches private chapters on actual D0 and orders; current candidates never replace established facts", async () => {
    const index = createStoryIndex({ readText });
    const ctx = context("S02");
    const calendar = calendarFor(ctx.state);
    const at = storyMoment(3,12,14);
    ctx.state = { ...ctx.state,calendar:{ ...calendar,clock:at,milestones:{ doduo_onset:storyMoment(3,8,9) } } };
    const first = await buildStoryContext(index,ctx);
    expect(first.trace.sources.map(s => s.ref)).toContain(manualPath+"#"+eventChapters.onset);
    expect(first.trace.sources.map(s => s.ref)).not.toContain(manualPath+"#"+eventChapters.security);
    const actual = first.extractor.context.calendar;
    expect(actual).toHaveProperty("established", { doduo_onset: storyMoment(3,8,9) });
    expect(actual.scene_locations).toHaveProperty("courtyard","偏院门边");
    ctx.state = { ...ctx.state,calendar:{...ctx.state.calendar!,milestones:{
      ...ctx.state.calendar!.milestones,return_order_received:at,
    }} };
    const ordinary = await buildStoryContext(index,ctx);
    expect(ordinary.trace.sources.map(s => s.ref)).not.toContain(manualPath+"#"+eventChapters.security);
    expect(ordinary.extractor.context.calendar).toHaveProperty("milestone_ids", expect.arrayContaining([
      "pianpian_plan_paused", "pianpian_plan_resumed", "laolintou_received_funds", "inquiry_order_received",
    ]));
    ctx.state = { ...ctx.state, calendar:{ ...ctx.state.calendar!,
      inquiry: { basis: { kind: "original" }, verified_at: at },
      milestones:{ ...ctx.state.calendar!.milestones, inquiry_order_received: at },
    } };
    const ordered = await buildStoryContext(index,ctx);
    expect(ordered.trace.sources.map(s => s.ref)).toContain(manualPath+"#"+eventChapters.security);
    expect(ordered.trace.sources.map(s => s.ref)).not.toContain(manualPath+"#"+eventChapters.onset);
  });
  it("loads adjacent original entries on an explicit out-of-character reference", async () => {
    const ctx = context("S01");
    ctx.command = { ...ctx.command, command_type:"ooc_question", payload:{ text:"原作条目 #112919 写的什么？" } };
    const prompt = await buildStoryContext(createStoryIndex({ readText }),ctx);
    expect(prompt.trace.sources.map(s => s.ref).filter(r => r.startsWith("02#"))).toEqual(["02#112918","02#112919","02#112920"]);
    expect(prompt.writer.user.length).toBeLessThan(24000);
  });
  it("does not allow out-of-character questions or unknown-voice text to change the scene or reveal the speaker", async () => {
    const ctx = context("S03");
    const proposal = internalFixtures.S03.proposals[0]!;
    const unknown = { ...ctx, state: { ...ctx.state, identity_known:false, visibility:"unknown_voice" as const } };
    const bad = { ...proposal, blocks: [{ kind:"dialogue", text:"林翩翩叹气了。" }] };
    expect(() => validateProposal(bad,unknown)).toThrow("INVALID_PROPOSAL");
    const ooc = { ...ctx, command: { ...ctx.command, command_type:"ooc_question" as const, payload:{ text:"怎么掷骰？" } } };
    await expect(createFixedNarrator(() => proposal).propose(ooc)).rejects.toThrow("INVALID_PROPOSAL");
  });
});
