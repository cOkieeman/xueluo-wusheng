import { expect, it, describe } from "vitest";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { StoryBlock } from "@xueluo/contracts";
import type { NarrativeProposal, StoryContext, WorldState } from "@xueluo/contracts/internal";
import { openingState } from "../../packages/engine/src/domain/reducer.js";
import { approveCues } from "../../packages/engine/src/domain/presentation.js";
import { illustrations, type IllustrationId } from "../../packages/engine/src/domain/scene-illustrations.js";
import { calendarFor, describeStoryMoment, storyMoment } from "../../packages/engine/src/domain/calendar.js";
import { endingFor } from "../../packages/engine/src/domain/ending.js";
import { createStoryIndex } from "../../packages/engine/src/retrieval/index.js";
import { buildStoryContext, createFixedNarrator } from "../../packages/engine/src/narrative/index.js";
import { createFixtureRuntime } from "../../packages/engine/src/runtime/testing.js";
import { createGameRuntime } from "@xueluo/engine";
import { createSqliteSandbox } from "../support/sqlite-sandbox.js";
import { memorySecrets, offlineHttp, storySource, submit, waitTurn } from "../support/game.js";

const root = resolve("哀鸿·雪落无声_v20.0");
const index = createStoryIndex({ readText: path => readFile(resolve(root, path), "utf8") });
function at(location: WorldState["location"], day: number, hour = 14): WorldState {
  const base = openingState();
  const clock = storyMoment(2, day, hour);
  const calendar = { ...calendarFor(base), clock };
  return { ...base, location, scene: { ...base.scene, ...describeStoryMoment(clock) }, calendar,
    visibility:"face_to_face", identity_known:true, intro_pending:false, gate_queue:false };
}
const palace = at("prince_residence", 13);
const grooming = at("prince_residence_grooming", 15, 18);
const outside = at("outside_beijing", 27);
const escaped: WorldState = { ...outside, ending: { ...endingFor(outside), left_estate:true, departed_via:"gate",
  together:true, zhiyou_alive:true, health:"risk_resolved", outcome:"HE", phase:"afterword" } };
const samples: Record<IllustrationId,{state:WorldState; text:string; nearMiss: WorldState}> = {
  cg01: { state: at("pox_temple_laundry",11), text:"她拾起地上的衣裳，抬眼和你四目相对。", nearMiss:at("pox_temple_laundry",12) },
  cg02: { state:at("pox_temple",11), text:"隔着半座殿，你看见神像前跪着的背影。", nearMiss:at("observation_ward",11) },
  cg03: { state:at("pox_temple",12), text:"挨近了，你看得清她合掌垂目的侧脸。", nearMiss:at("pox_temple",13) },
  cg04: { state:{ ...palace,calendar:{ ...palace.calendar!,disguised_residence_visit:true } }, text:"你从院里的人群中望见了翩翩。", nearMiss:palace },
  cg05: { state:{ ...grooming,calendar:{ ...grooming.calendar!,milestones:{flower_festival_grooming:grooming.calendar!.clock} } },
    text:"你看见她正对镜梳妆，预备今晚献舞。", nearMiss:grooming },
  cg06: { state:{...at("courtyard",25),cg06_doorway:true}, text:"她垂眸沉思，眼圈微红。", nearMiss:{...at("courtyard",25),cg06_doorway:true,visibility:"behind_wall"} },
  cg07: { state:escaped, text:"你们在北京城外的村里住下了。", nearMiss:{...escaped,ending:{...escaped.ending!,phase:"announced"}} },
};
function context(state:WorldState): StoryContext {
  return { story_version:"v20.0",campaign_id:"c",branch_id:"b",turn_id:"t",generation_attempt_id:"g",state_version:4,session_revision:2,
    command:{campaign_id:"c",branch_id:"b",operation_id:"op",command_type:"player_action",payload:{text:"我留心眼前的情形。"},
      expected_state_version:4,expected_session_revision:2},state,history:[] };
}
function cues(id:IllustrationId,state:WorldState,text:string,quote = text,kind:StoryBlock["kind"]="narration") {
  const block = {block_id:"bl",turn_id:"t",candidate_id:"p",seq:0,kind,text};
  const dialogue: StoryBlock = {...block,block_id:"reply",seq:1,kind:"dialogue",text:"你还在么？",
    speaker:{identity_confirmed:true,display_name:"林翩翩",speaker_id:"pianpian"}};
  const proposal: NarrativeProposal = {blocks:[{kind,text}], response_point:{type:"free_action"}, events:[],sources:[],
    presentation:[{kind:id,observed:illustrations[id].observed,evidence:quote}]};
  return approveCues(proposal,context(state),id === "cg06" ? [block,dialogue] : [block],5,state);
}
describe("v20.0 seven formal illustrations", () => {
  it("does not use a passing downward glance as CG06 evidence", () => {
    expect(cues("cg06", samples.cg06.state, "她垂眼数着桌上的铜钱。").some(c => c.channel === "cg")).toBe(false);
  });
  it("does not use a neighboring hypothetical, unseen or paragraph-separated prayer to approve a temple CG", () => {
    const evidence = "门边映出她的背影";
    const state = samples.cg02.state;
    expect(cues("cg02", state, "要是她在殿内神像前跪着。" + evidence + "。", evidence)).toEqual([]);
    expect(cues("cg02", state, "神像前并未见她跪拜。" + evidence + "。", evidence)).toEqual([]);
    expect(cues("cg02", state, "神像前她正跪拜。\n\n" + evidence + "。", evidence)).toEqual([]);
  });
  it("recognizes the actual MiniMax near prayer view without treating a folded-hand posture alone as prayer", () => {
    const state = samples.cg03.state;
    const evidence = "从这个角度只能看见她小半张侧脸";
    const posture = "那名女子仍伏在蒲团上，双手合在身前，香烟从她低垂的眉目前缓缓掠过。";
    expect(cues("cg03", state, posture + evidence + "。", evidence)).toEqual([
      expect.objectContaining({ asset_id: "cg_03" }),
    ]);
    expect(cues("cg03", state, "她双手合在身前站着。" + evidence + "。", evidence)).toEqual([]);
    expect(cues("cg03", state, "如果" + posture + evidence + "。", evidence)).toEqual([]);
    expect(cues("cg03", state, "她并未伏在蒲团上，双手合在身前。" + evidence + "。", evidence)).toEqual([]);
    expect(cues("cg03", { ...state, visibility: "behind_wall" }, posture + evidence + "。", evidence)).toEqual([]);
  });
  it.each(Object.keys(samples) as IllustrationId[])("approves %s with the original PNG dimensions only at its actual viewpoint", async id => {
    const {state,text,nearMiss} = samples[id];
    const cg = cues(id,state,text).find(cue => cue.channel === "cg");
    const bytes = await readFile(resolve(root,"CG",id.slice(2)+".png"));
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    expect(cg).toMatchObject({asset_id:"cg_"+id.slice(2),timing:"on_turn_end",once_per_campaign:true,
      anchor_block_id:id === "cg06" ? "reply" : "bl",
      media_meta:{width,height,orientation:width > height ? "landscape" : "portrait",label_hidden:true}});
    expect(cg).not.toHaveProperty("observed");
    expect(cues(id,nearMiss,text)).toEqual([]);
    expect(cues(id,state,"如果"+text,text)).toEqual([]);
    expect(cues(id,state,"并无眼前见闻。",text)).toEqual([]);
    expect(cues(id,state,text,text,"dialogue")).toEqual([]);
    const prompt = await buildStoryContext(index,context(state));
    expect(prompt.trace.sources.some(item => item.ref.endsWith("#"+id))).toBe(true);
    expect(prompt.extractor.context.illustration_options).toContainEqual({kind:id,observed:illustrations[id].observed});
    expect(prompt.writer.user).not.toContain("#"+id);
  });
  it("keeps temple distance and near profile separate and anchors only the last supported view", () => {
    const {state,text} = samples.cg02;
    const close = samples.cg03.text;
    expect(cues("cg03",state,text)).toEqual([]);
    expect(cues("cg02",state,close)).toEqual([]);
    const block: StoryBlock = {block_id:"one",candidate_id:"p",turn_id:"t",seq:0,kind:"narration",text:text+close};
    const proposal: NarrativeProposal = {blocks:[{kind:"narration",text:block.text}],response_point:{type:"free_action"},events:[],sources:[],
      presentation:[{kind:"cg03",observed:"temple_prayer_near_profile",evidence:close},
        {kind:"cg02",observed:"temple_prayer_distant_back",evidence:text}]};
    expect(approveCues(proposal,context(state),[block],5,state).map(c => c.asset_id)).toEqual(["cg_03"]);
  });
  it("rejects a pending decision to leave and a future southern journey", () => {
    const {state,text} = samples.cg06;
    expect(cues("cg06",{...state,relationships:"agreed"},text)).toEqual([]);
    const end = samples.cg07;
    for (const change of [{together:false},{health:"ill_at_risk"},{departed_via:null},{zhiyou_alive:false}] as const) {
      expect(cues("cg07",{...escaped,ending:{...escaped.ending!,...change}},end.text)).toEqual([]);
    }
    expect(cues("cg07",escaped,"你们将来想去江南。")).toEqual([]);
    expect(cues("cg07",escaped,"你们商量着想去江南。")).toEqual([]);
    expect(cues("cg03",samples.cg03.state,"你看得清她垂目的侧脸，可她并未合掌。")).toEqual([]);
  });
  it.each(Object.keys(samples) as IllustrationId[])("commits %s through the runtime and requires actual exposure receipt", async id => {
    const db = await createSqliteSandbox();
    try {
      const {state,text} = samples[id];
      const blocks: NarrativeProposal["blocks"] = [{kind:"narration",text}];
      if (id === "cg06") blocks.push({kind:"dialogue",speaker:"pianpian",text:"知宥，你还在么？"});
      const narrator = createFixedNarrator(() => ({blocks,events:[],sources:[],response_point:{type:"free_action"},
        presentation:[{kind:id,observed:illustrations[id].observed,evidence:text}]}));
      const runtime = await createFixtureRuntime({sqlite:db.open(),secrets:memorySecrets(),http:offlineHttp,storySource,narrator},state);
      const start = await runtime.createCampaign({});
      const submitted = await submit(runtime,start,id === "cg07" ? {command_type:"continue_narration",payload:{}}
        : {command_type:"player_action",payload:{text:"我留心眼前的情形。"}});
      const turn = await waitTurn(runtime,start.campaign_id,submitted.turn_id!,t => t.phase === "failed" || t.phase === "committed");
      expect(turn).toMatchObject({phase:"committed",error:null});
      const snapshot = await runtime.getPlayerState(start.campaign_id);
      const cg = snapshot.cues.find(cue => cue.channel === "cg");
      expect(cg?.asset_id).toBe("cg_"+id.slice(2));
      expect(snapshot.seen_cg_asset_ids).toEqual([]);
      expect(await runtime.recordCgExposure(start.campaign_id,{cue_id:cg!.cue_id})).toEqual({recorded:true});
      expect(await runtime.recordCgExposure(start.campaign_id,{cue_id:cg!.cue_id})).toEqual({recorded:false});
      expect((await runtime.getPlayerState(start.campaign_id)).seen_cg_asset_ids).toContain(cg!.asset_id);
    } finally { await db.dispose(); }
  });
  it("approves the observed laundry encounter on the arrival turn after real movement and contact events", async () => {
    const db = await createSqliteSandbox();
    try {
      const startState: WorldState = { ...at("observation_ward",11),visibility:"offstage",identity_known:false };
      const text = samples.cg01.text;
      const narrator = createFixedNarrator(() => ({
        blocks:[{kind:"narration",text:"你走到痘神庙的晾衣处。"+text}],events:[{type:"scene_moved",location:"pox_temple_laundry",method:"travel"},
          {type:"scene_contact",mode:"face_to_face"}],sources:[],response_point:{type:"free_action"},
        presentation:[{kind:"cg01",observed:"laundry_mutual_glance",evidence:text}],
      }));
      const runtime = await createFixtureRuntime({sqlite:db.open(),secrets:memorySecrets(),http:offlineHttp,storySource,narrator},startState);
      const start = await runtime.createCampaign({});
      const submitted = await submit(runtime,start,{command_type:"player_action",payload:{text:"我走到晾衣处去看看。"}});
      const turn = await waitTurn(runtime,start.campaign_id,submitted.turn_id!,t => t.phase === "failed" || t.phase === "committed");
      expect(turn).toMatchObject({phase:"committed",error:null});
      expect((await runtime.getPlayerState(start.campaign_id)).cues.map(c => c.asset_id)).toEqual(["cg_01"]);
    } finally { await db.dispose(); }
  });
  it("reaches the first original CG from an ordinary new campaign using the real model adapter and SQLite", async () => {
    const db = await createSqliteSandbox();
    try {
      const text = samples.cg01.text;
      const proposals: NarrativeProposal[] = [
        {blocks:[{kind:"narration",text:"守卫点点头。板车将你转送到了痘神庙东偏院。"}],
          events:[{type:"scene_moved",location:"observation_ward",method:"observation_transfer"}],response_point:{type:"free_action"},sources:[]},
        {blocks:[{kind:"narration",text:"你在院里睡了一夜，直到次日早上才醒。"}],events:[{type:"story_time_advanced",minutes:840}],
          response_point:{type:"free_action"},sources:[]},
        {blocks:[{kind:"narration",text:"你走到痘神庙的晾衣处。"+text}],events:[{type:"scene_moved",location:"pox_temple_laundry",method:"travel"},{type:"scene_contact",mode:"face_to_face"}],
          presentation:[{kind:"cg01",observed:"laundry_mutual_glance",evidence:text}],response_point:{type:"free_action"},sources:[]},
      ];
      const replies = proposals.flatMap(({ blocks, ...proposal }) => [{ blocks }, proposal]);
      const http = { request: async () => {
        const reply = replies.shift();
        if (!reply) throw new Error("Unexpected model invocation");
        return { status:200,headers:{},text:JSON.stringify({choices:[{finish_reason:"stop",message:{content:JSON.stringify(reply)}}]}) };
      } };
      const runtime = await createGameRuntime({sqlite:db.open(),secrets:memorySecrets(),http,storySource});
      await runtime.saveModelConfig({provider:"openai_compatible",model:"fixture",base_url:"https://example.test",api_key:"local-test-only"});
      let current = await runtime.createCampaign({});
      current = (await submit(runtime,current,{command_type:"skip_intro",payload:{}})).snapshot;
      for (const action of ["我同意转送，随守卫去东偏院。","我在院里休息一夜，等到次日早上。","我走到晾衣处去看看。"]) {
        const result = await submit(runtime,current,{command_type:"player_action",payload:{text:action}});
        const turn = await waitTurn(runtime,current.campaign_id,result.turn_id!,t => t.phase === "failed" || t.phase === "committed");
        expect(turn).toMatchObject({phase:"committed",error:null});
        current = await runtime.getPlayerState(current.campaign_id);
      }
      expect(replies).toHaveLength(0);
      expect(current.scene_meta).toMatchObject({lunar_date:"顺治六年二月十一",location_label:"痘神庙晾衣处"});
      expect(current.cues.map(c => c.asset_id)).toEqual(["cg_01"]);
    } finally { await db.dispose(); }
  });
});
