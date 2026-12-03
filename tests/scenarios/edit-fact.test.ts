import { afterEach, beforeEach, expect, it } from "vitest";
import type { GameRuntimePort, PlayerSnapshot } from "@xueluo/contracts";
import type { NarrativeProposal, StoryContext, WorldState } from "@xueluo/contracts/internal";
import { internalFixtures } from "../../packages/contracts/src/fixtures/internal.js";
import { endingFor } from "../../packages/engine/src/domain/ending.js";
import { openingState } from "../../packages/engine/src/domain/reducer.js";
import { createFixtureRuntime } from "../../packages/engine/src/runtime/testing.js";
import type { BranchRow } from "../../packages/engine/src/runtime/records.js";
import { SqliteRepository } from "../../packages/engine/src/storage/index.js";
import { command, memorySecrets, offlineHttp, storySource, submit, waitTurn } from "../support/game.js";
import { createSqliteSandbox } from "../support/sqlite-sandbox.js";

let db: Awaited<ReturnType<typeof createSqliteSandbox>>;
beforeEach(async () => { db = await createSqliteSandbox(); });
afterEach(async () => { await db.dispose(); });
const court = internalFixtures.S02.initial_state;
function observed(text: string): NarrativeProposal {
  return {blocks:[{kind:"narration",text}],events:[{type:"player_observed",fact:text}],response_point:{type:"free_action"},sources:[]};
}
async function boot(script: NarrativeProposal[], initial: WorldState = court) {
  const sqlite = db.open();
  const contexts: StoryContext[] = [];
  const options = {sqlite,http:offlineHttp,secrets:memorySecrets(),storySource,narrator:{
    propose: async (context: StoryContext) => {
      contexts.push(context);
      const proposal = script.shift();
      if (!proposal) throw new Error("Unexpected extra model call");
      return proposal;
    },
  }};
  const runtime = await createFixtureRuntime(options,initial);
  return {runtime, repo:new SqliteRepository(sqlite), contexts, options, first:await runtime.createCampaign({})};
}
async function settled(game: GameRuntimePort, cid: string, tid: string) {
  const turn = await waitTurn(game,cid,tid,t => t.phase === "committed" || t.phase === "failed");
  expect(turn.error).toBeNull();
  return game.getPlayerState(cid);
}
async function act(game: GameRuntimePort, state: PlayerSnapshot, text: string) {
  const sent = await submit(game,state,{command_type:"player_action",payload:{text}});
  return settled(game,state.campaign_id,sent.turn_id!);
}
function edit(state: PlayerSnapshot, turn_id: string, text: string, block_id?: string) {
  const payload = { turn_id, text, ...(block_id ? {block_id} : {}) };
  return command(state,{command_type:"edit_fact",payload});
}

it("replays the replacement player input from the selected turn's parent and preserves the discarded future on its original route", async () => {
  const firstFact = "案头摆着一封信。";
  const oldFact = "信封上写着辰时。";
  const laterFact = "守卫后来取走了信。";
  const alternateFact = "窗外的院门敞着。";
  const {runtime,first,repo,contexts,options} = await boot([firstFact,oldFact,laterFact,alternateFact].map(observed));
  const cid = first.campaign_id;
  const atDesk = await act(runtime,first,"我走到案边。");
  const atLetter = await act(runtime,atDesk,"我看信封。");
  const original = await act(runtime,atLetter,"我等一会。");
  const oldHistory = await runtime.getHistory(cid,original.branch_id);
  const replacement = "我抬头看窗外。";
  const request = edit(original,atLetter.turn_id!,replacement);
  const accepted = await runtime.submitCommand(cid,request);
  if (!accepted.ok) throw new Error(accepted.error.code);
  const revised = await settled(runtime,cid,accepted.turn_id!);
  expect(revised.branch_id).not.toBe(original.branch_id);
  const rewritten = (await runtime.getHistory(cid,revised.branch_id)).blocks;
  expect(rewritten.map(b => b.text)).toEqual([atDesk.latest_blocks[0]!.text,firstFact,replacement,alternateFact]);
  expect(await runtime.getHistory(cid,original.branch_id)).toEqual(oldHistory);
  expect(contexts.at(-1)?.command).toMatchObject({command_type:"player_action",payload:{text:replacement}});
  expect(contexts.at(-1)?.state.facts).toContain(firstFact);
  expect(contexts.at(-1)?.state.facts).not.toContain(oldFact);
  const readFacts = (branch: string) => repo.transaction(async tx => (await tx.get<BranchRow>("branches",cid,branch))!.state.facts);
  expect(await readFacts(original.branch_id)).toEqual([...court.facts,firstFact,oldFact,laterFact]);
  expect(await readFacts(revised.branch_id)).toEqual([...court.facts,firstFact,alternateFact]);
  expect(await runtime.submitCommand(cid,request)).toEqual(accepted);
  expect(await runtime.listBranches(cid)).toHaveLength(2);
  expect(contexts).toHaveLength(4);
  const crossed = await runtime.submitCommand(cid,edit(revised,original.turn_id!,"我重看后来的信。"));
  expect(crossed.ok).toBe(false);
  expect(await runtime.listBranches(cid)).toHaveLength(2);
  const restarted = await createFixtureRuntime({...options,sqlite:db.open()},court);
  expect((await restarted.getPlayerState(cid)).latest_blocks).toEqual(revised.latest_blocks);
  const imported = await restarted.importSaveArchive(await restarted.exportSaveArchive(cid));
  if (!imported.ok) throw new Error(imported.error.code);
  expect((await restarted.getHistory(imported.campaign_id,original.branch_id)).blocks).toEqual(oldHistory.blocks);
  expect((await restarted.getHistory(imported.campaign_id,revised.branch_id)).blocks).toEqual(rewritten);
});

it.each(["narration","dialogue"] as const)("replaces an adopted %s block with privately supplied editorial direction, retaining the original player input",async kind => {
  const action = "我在门边等她开口。";
  const original = kind === "narration" ? "门边放着一盏灯。" : "这是我留下的。";
  const replacement = kind === "narration" ? "门边放着一只竹篮。" : "这是春杏留下的。";
  const propose = (text: string): NarrativeProposal => ({...observed(text),blocks:[{kind,text,...(kind === "dialogue" ? {speaker:"pianpian" as const} : {})}]});
  const later = "门外传来了更鼓声。";
  const {runtime,first,contexts,options} = await boot([propose(original),propose(replacement),observed(later)]);
  const before = await act(runtime,first,action);
  const block = before.latest_blocks.find(b => b.kind === kind)!;
  const accepted = await runtime.submitCommand(first.campaign_id,edit(before,before.turn_id!,replacement,block.block_id));
  if (!accepted.ok) throw new Error(accepted.error.code);
  const after = await settled(runtime,first.campaign_id,accepted.turn_id!);
  expect(contexts.at(-1)).toMatchObject({command:{command_type:"player_action",payload:{text:action}},
    fact_edit:{candidate_id:block.candidate_id,block_id:block.block_id,replacement}});
  expect(after.latest_blocks.filter(b => b.kind === "player_action").map(b => b.text)).toEqual([action]);
  expect(after.latest_blocks.find(b => b.kind === kind)?.text).toBe(replacement);
  expect(JSON.stringify(after)).not.toContain("fact_edit");
  const archive = await runtime.exportSaveArchive(first.campaign_id);
  const restarted = await createFixtureRuntime({...options,sqlite:db.open()},court);
  const imported = await restarted.importSaveArchive(archive);
  if (!imported.ok) throw new Error(imported.error.code);
  const resumed = await restarted.getPlayerState(imported.campaign_id);
  expect(resumed.latest_blocks).toEqual(after.latest_blocks);
  const continued = await act(restarted,resumed,"我停下来听外面的声音。");
  expect(continued.latest_blocks.at(-1)?.text).toBe(later);
  expect(contexts.at(-1)?.state.facts).toContain(replacement);
  expect(contexts.at(-1)?.state.facts).not.toContain(original);
});

it("leaves an unsubstantiated replacement unadopted and keeps the original blocks and facts intact", async () => {
  const {runtime,first,repo} = await boot([observed("门边放着一盏灯。"),observed("桌上摊着书。")]);
  const before = await act(runtime,first,"我在门边等。");
  const source = before.latest_blocks.at(-1)!;
  const sent = await runtime.submitCommand(first.campaign_id,edit(before,before.turn_id!,"门边放着一只竹篮。",source.block_id));
  if (!sent.ok) throw new Error(sent.error.code);
  const failed = await waitTurn(runtime,first.campaign_id,sent.turn_id!,t => ["failed","committed"].includes(t.phase));
  expect(failed.error?.code).toBe("INVALID_PROPOSAL");
  expect(failed.candidates.every(c => !c.adopted)).toBe(true);
  const prior = await repo.transaction(tx => tx.get<BranchRow>("branches",first.campaign_id,before.branch_id));
  expect(prior?.state.facts.at(-1)).toBe(source.text);
});

it("rejects a corrected Pianpian line spoken by the guard even when its words match the request exactly", async () => {
  const original = "这只竹篮是我的。";
  const replacement = "这只竹篮是春杏的。";
  const source: NarrativeProposal = {...observed(original),blocks:[{kind:"dialogue",speaker:"pianpian",text:original}]};
  const misattributed: NarrativeProposal = {...observed(replacement),blocks:[{kind:"dialogue",speaker:"guard",text:replacement}]};
  const {runtime,first} = await boot([source,misattributed]);
  const before = await act(runtime,first,"我听她说竹篮的来历。");
  const line = before.latest_blocks.find(b => b.kind === "dialogue")!;
  const sent = await runtime.submitCommand(first.campaign_id,edit(before,before.turn_id!,replacement,line.block_id));
  if (!sent.ok) throw new Error(sent.error.code);
  const failed = await waitTurn(runtime,first.campaign_id,sent.turn_id!,t => ["failed","committed"].includes(t.phase));
  expect(failed.error?.code).toBe("INVALID_PROPOSAL");
  expect(failed.candidates).toHaveLength(0);
  expect((await runtime.getHistory(first.campaign_id,before.branch_id)).blocks.at(-1)).toEqual(line);
});

it("protects the fixed introduction and an already resolved fate record against either kind of edit", async () => {
  const intro = await boot([],openingState());
  const initial = intro.first;
  for (const block of [undefined,initial.latest_blocks[0]!.block_id]) {
    expect((await intro.runtime.submitCommand(initial.campaign_id,edit(initial,initial.turn_id!,"我改掉开场。",block))).ok).toBe(false);
  }
  expect(await intro.runtime.listBranches(initial.campaign_id)).toHaveLength(1);
  const exit = "你们一起走出了城门。";
  const depart: NarrativeProposal = {...observed(exit),events:[{type:"pianpian_departed",via:"gate",together:true,evidence:exit}]};
  const game = await boot([depart],{...court,ending:{...endingFor(court),left_estate:true,health:"ill_at_risk"}});
  const pending = await act(game.runtime,game.first,"我陪她出城。");
  const fate = pending.pending_fate!;
  const rolled = await submit(game.runtime,pending,{command_type:"submit_player_roll",payload:{decision_id:fate.decision_id,raw_roll:11}});
  const finished = await settled(game.runtime,pending.campaign_id,rolled.turn_id!);
  for (const block of [undefined,finished.latest_blocks[0]!.block_id]) {
    expect((await game.runtime.submitCommand(pending.campaign_id,edit(finished,fate.turn_id,"她这一次没能活下来。",block))).ok).toBe(false);
  }
  expect(await game.runtime.listBranches(pending.campaign_id)).toHaveLength(1);
});

it("preserves a locked ordinary die when rewriting only the result's narrative and refuses direct edits to its numeric block", async () => {
  const gate = internalFixtures.S01;
  const ordinary: NarrativeProposal = {...gate.proposals[0]!,decision:{...gate.proposals[0]!.decision!,kind:"ordinary",difficulty_dc:13}};
  const oldText = "前面的人说了声要过桥。";
  const newText = "前面的人说了声要走南门。";
  const game = await boot([ordinary,observed(oldText),observed(newText)],{...gate.initial_state,player_specialty:"cunning"});
  const played = await submit(game.runtime,game.first,{command_type:"player_action",payload:{text:"我细听前面两个人说话。"}});
  const cid = game.first.campaign_id;
  await waitTurn(game.runtime,cid,played.turn_id!,t => t.phase === "awaiting_decision_confirmation");
  const ready = await game.runtime.getPlayerState(cid);
  const roll = await submit(game.runtime,ready,{command_type:"submit_player_roll",payload:{decision_id:ready.pending_decision!.decision_id,raw_roll:15}});
  const original = await settled(game.runtime,cid,roll.turn_id!);
  const result = original.latest_blocks.find(b => b.kind === "decision_result")!;
  expect((await game.runtime.submitCommand(cid,edit(original,original.turn_id!,"改成二十点。",result.block_id))).ok).toBe(false);
  const narrative = original.latest_blocks.find(b => b.kind === "narration")!;
  const rewritten = await game.runtime.submitCommand(cid,edit(original,original.turn_id!,newText,narrative.block_id));
  if (!rewritten.ok) throw new Error(rewritten.error.code);
  const revised = await settled(game.runtime,cid,rewritten.turn_id!);
  expect(game.contexts.at(-1)?.decision?.raw_roll).toBe(15);
  expect(revised.latest_blocks.find(b => b.kind === "decision_result")?.text).toBe(result.text);
  expect(revised.latest_blocks.find(b => b.kind === "narration")?.text).toBe(newText);
  expect(revised.pending_decision).toBeNull();
});

it.each([true,false])("reuses a locked check after editing its input only if the action and stakes still match (same=%s)", async same => {
  const gate = internalFixtures.S01;
  const ordinary: NarrativeProposal = {...gate.proposals[0]!,decision:{...gate.proposals[0]!.decision!,kind:"ordinary",difficulty_dc:13}};
  const nextCheck: NarrativeProposal = same ? ordinary : {...ordinary,decision:{...ordinary.decision!,
    action_summary:"辨认碑文上的小字",success_stakes:"看清碑文。",failure_stakes:"字迹仍然模糊。"}};
  const game = await boot([ordinary,observed("前面的人压低了声音。"),nextCheck,observed("你听清了前面的谈话。")],
    {...gate.initial_state,player_specialty:"cunning"});
  const cid = game.first.campaign_id;
  const opened = await submit(game.runtime,game.first,{command_type:"player_action",payload:{text:"我想听清他们说话。"}});
  await waitTurn(game.runtime,cid,opened.turn_id!,t => t.phase === "awaiting_decision_confirmation");
  const ready = await game.runtime.getPlayerState(cid);
  const lock = await submit(game.runtime,ready,{command_type:"submit_player_roll",payload:{decision_id:ready.pending_decision!.decision_id,raw_roll:15}});
  const original = await settled(game.runtime,cid,lock.turn_id!);
  const sent = await game.runtime.submitCommand(cid,edit(original,original.turn_id!,same ? "我侧耳听清他们说什么。" : "我凑近去辨认碑上的字迹。"));
  if (!sent.ok) throw new Error(sent.error.code);
  if (same) {
    const revised = await settled(game.runtime,cid,sent.turn_id!);
    expect(revised.latest_blocks.find(b => b.kind === "decision_result")?.text).toBe(original.latest_blocks.find(b => b.kind === "decision_result")?.text);
  } else {
    const newCheck = await waitTurn(game.runtime,cid,sent.turn_id!,t => t.phase === "awaiting_decision_confirmation" || t.phase === "committed");
    expect(newCheck.phase).toBe("awaiting_decision_confirmation");
    expect(newCheck.decision).toMatchObject({action_summary:"辨认碑文上的小字",raw_roll:null});
  }
});
