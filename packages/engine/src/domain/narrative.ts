import { ResponsePointSchema, StoryBlockSchema } from "@xueluo/contracts";
import type { ResponsePoint, StoryBlock } from "@xueluo/contracts";
import { CalendarMilestoneSchema, NarrativeProposalSchema } from "@xueluo/contracts/internal";
import type { NarrativeProposal, StoryContext, WorldEvent, WorldState } from "@xueluo/contracts/internal";
import { canEavesdrop, GATE_RULE, usefulOrdinaryRoll } from "./rules.js";
import { reduceEvent } from "./reducer.js";
import { calendarFor, InvalidCalendarEvent, shelterTransferWindowOpen } from "./calendar.js";
import { fastForwardBudget, maxPlayerActionMinutes } from "./fast-forward.js";
import { checkFastForwardBoundary } from "./fast-forward-boundary.js";
import { approvesEndingEvent, normalizePendingReconciliation, ReconciliationProposalError } from "./ending-evidence.js";
import { shouldRollFate } from "./ending.js";

import { illustrations } from "./scene-illustrations.js";
import { summarizeZodIssues } from "../narrative/diagnostics.js";

export class InvalidProposal extends Error {
  constructor(message: string, readonly internalReason = message) { super(message); }
}

const internalTerms = [
  ...CalendarMilestoneSchema.options, ...Object.values(illustrations).map(cg => cg.observed),
  "default_candidates", "next_default_candidate", "calendar_milestone", "inquiry_verified", "original_records", "milestone_ids", "story_time_advanced", "reconciliation_notes",
  "cg_conditions", "future_events", "narrator_notes", "short_action_time_limit_minutes", "action_time_limit_minutes", "turn_preset", "calendar_events", "scene_moves",
  "scene_contacts", "eavesdropping_decision", "question_from", "last_dialogue", "fast_forward_question_option", "calendar_focus", "departure_focus",
  "evidence_from_block", "writer_issue", "player_agency", "unauthorized_transition", "wall_crack", "passage_fact", "快进时限", "后台节点",
];

function assertVisible(text: string, context: StoryContext, scope?: "response_point" | "fact" | "decision"): void {
  const { state, history, command } = context;
  const names = state.identity_known || state.visibility !== "unknown_voice" ? [] : ["林翩翩", "翩翩", "林姑娘", "林氏", "pianpian"];
  const playerWords = "text" in command.payload ? command.payload.text : "";
  const known = history.map((block) => block.text).join("\n") + "\n" + playerWords;
  const undisclosed = Object.values(state.knowledge).flat().filter((value) => !known.includes(value) && !state.facts.includes(value));
  const privatePhrases = [...names, ...state.reflection, ...undisclosed, "Reflection", "主持私记", "私用索引", "02_原作文本.md"];
  const lower = text.toLowerCase();
  if (internalTerms.some(term => lower.includes(term)) ||
      privatePhrases.some((phrase) => phrase.length >= 2 && lower.includes(phrase.toLowerCase()))) {
    const message = "Private narrative material";
    throw new InvalidProposal(message, scope ? `${message} (${scope})` : message);
  }
}

export function lockedTutorialProposal(decision: StoryContext["decision"]): NarrativeProposal | undefined {
  if (decision?.rule_ref !== GATE_RULE || decision.raw_roll === null) return undefined;
  return {
    blocks: decision.succeeded ? [
      { kind: "narration", text: "高个朝前面望了望。「这么冷的天，怎么还挨个看？」" },
      { kind: "narration", text: "矮个压低了声音。「旗里怕出痘呀。我听人说，真出了痘，旗人十个里头要死八九个，汉人也要死三四个。城门上这才加了一道查验。」" },
      { kind: "narration", text: "高个搓了搓手。「我家老二发过，亏得熬过来了。」队伍还在原地。你打算怎么做？" },
    ] : [
      { kind: "narration", text: "风一阵紧过一阵，后半句话叫风声盖住了。等你再侧过耳去，两个人已经收了声。前头守卫还在查验，你仍站在队伍里。你打算怎么做？" },
    ],
    events: [], response_point: { type: "free_action" }, sources: [GATE_RULE],
  };
}

export function approveNarrative(context: StoryContext, raw: unknown): {
  proposal: NarrativeProposal; events: WorldEvent[]; response: ResponsePoint;
} {
  const parsed = NarrativeProposalSchema.safeParse(raw);
  if (!parsed.success) {
    throw new InvalidProposal("Malformed narrative", `Malformed narrative: ${summarizeZodIssues(parsed.error.issues)}`);
  }
  const proposal = normalizePendingReconciliation(parsed.data);
  const response = ResponsePointSchema.safeParse(proposal.response_point);
  if (!response.success) throw new InvalidProposal("Malformed response point");
  const { state, command, decision } = context;
  const isOoc = command.command_type === "ooc_question";
  const forward = command.command_type === "fast_forward";
  const forwardLimit = forward ? fastForwardBudget(state, command.payload.minutes) : 0;
  const playerAction = command.command_type === "player_action";
  if (context.fact_edit && (proposal.decision || !proposal.blocks.some(block =>
    block.kind === context.fact_edit!.kind && block.text === context.fact_edit!.replacement))) {
    throw new InvalidProposal("The historical correction was not applied");
  }
  const publicText = proposal.blocks.map((block) => block.text).join("\n");
  assertVisible(publicText, context);
  if (forward) {
    if (forwardLimit <= 0) throw new InvalidProposal("Fast forward has no authorization");
    const boundaryError = checkFastForwardBoundary(proposal);
    if (boundaryError) throw new InvalidProposal(boundaryError);
  }
  if (proposal.response_point.type === "npc_question_pending") {
    if (!proposal.response_point.question.trim()) throw new InvalidProposal("Empty pending question");
    assertVisible(proposal.response_point.question, context, "response_point");
  }
  if (proposal.blocks.some((block) => isOoc ? block.kind !== "ooc_answer" : !["narration", "dialogue"].includes(block.kind))) {
    throw new InvalidProposal("Engine-owned block kind");
  }
  if (proposal.blocks.some(block => block.speaker === "player")) throw new InvalidProposal("Narrator spoke for the player");
  if (isOoc) {
    if (proposal.decision || proposal.events.length || proposal.presentation?.length) {
      throw new InvalidProposal("Out-of-character answer changes story");
    }
    return { proposal, events: [], response: state.response_point };
  }
  if (state.ending?.outcome && (proposal.decision ||
      proposal.events.some(event => event.type !== "reconciliation_spoken"))) {
    throw new InvalidProposal("Epilogue cannot rewrite the established outcome");
  }
  if (proposal.decision) {
    if (decision || proposal.events.length || command.command_type !== "player_action") throw new InvalidProposal("Unexpected decision");
    if (proposal.decision.kind === "gate_eavesdropping" && !canEavesdrop(state, command)) {
      throw new InvalidProposal("Teaching preconditions not met");
    }
    if (proposal.decision.kind === "ordinary") {
      if (!usefulOrdinaryRoll(proposal.decision, state.player_specialty)) throw new InvalidProposal("Roll cannot affect the outcome");
      for (const clue of [proposal.decision.action_summary, proposal.decision.success_stakes, proposal.decision.failure_stakes]) {
        assertVisible(clue, context, "decision");
      }
      return { proposal, events: [], response: state.response_point };
    }
    // The result of the teaching check is still hidden. The same source gives its pre-roll setup.
    const preview: NarrativeProposal = {
      ...proposal, blocks: [{ kind: "narration", text: "前面两个人说着话。风声和队伍里的人声盖住了几句，得侧耳才能听清。" }],
      presentation: [],
    };
    return { proposal: preview, events: [], response: state.response_point };
  }
  const tutorial = lockedTutorialProposal(decision);
  if (tutorial) {
    const events: WorldEvent[] = [{ type: "tutorial_used" }, { type: "response_point_set", response_point: tutorial.response_point }];
    if (decision?.succeeded) events.unshift({ type: "player_observed", fact: "城门因畏痘加查。队中人转述，已出痘者中旗人十之八九、汉人十之三四未能熬过。" });
    return { proposal: tutorial, events, response: tutorial.response_point };
  }
  const events: WorldEvent[] = [];
  let next = state;
  let elapsed = 0;
  let reachedChoice = false;
  for (const proposed of proposal.events) {
    const event: WorldEvent = proposed.type === "time_elapsed" ? { type: "story_time_advanced", minutes: proposed.minutes } : proposed;
    if (forward && !["story_time_advanced", "player_observed", "scene_contact"].includes(event.type)) {
      throw new InvalidProposal("Waiting does not authorize another action");
    }
    switch (event.type) {
      case "left_gate_queue":
        if (!playerAction || !next.gate_queue || next.location !== "yongding_gate" || decision?.succeeded === false) {
          throw new InvalidProposal("Leaving queue not authorized");
        }
        break;
      case "story_time_advanced": {
        elapsed += event.minutes;
        const outsideAuthorization = forward ? elapsed > forwardLimit || reachedChoice
          : !playerAction || elapsed > maxPlayerActionMinutes;
        if (outsideAuthorization) throw new InvalidProposal("Time elapsed outside the authorized interval");
        break;
      }
      case "scene_moved":
        if (!playerAction || decision?.succeeded === false) {
          throw new InvalidProposal("Scene change lacks an authorized action and result");
        }
        // Stricter entry rules apply to new proposals. Already committed events still replay.
        if (event.method === "shelter_transfer" && !shelterTransferWindowOpen(next)) {
          throw new InvalidProposal("Shelter transfer is before the scheduled morning");
        }
        break;
      case "scene_contact":
        if (forward && events.some(previous => previous.type === "scene_contact" && previous.mode !== "offstage")) {
          throw new InvalidProposal("Fast forward continued past a player choice");
        }
        break;
      case "wall_discovered":
        break;
      case "inquiry_verified":
        if (event.basis.kind === "corroborated" && !event.basis.accounts.every(({ fact }) => state.facts.includes(fact))) {
          throw new InvalidProposal("An alternative investigation needs prior corroboration");
        }
        break;
      case "calendar_milestone":
        if (event.statement && !state.facts.includes(event.statement)) {
          throw new InvalidProposal("An alternative statement must first be established in the story");
        }
        break;
      case "sachet_transfer": {
        const acrossCourtyardWall = event.from === "pianpian" && event.to === "player" &&
          ((next.location === "courtyard_outer_wall" && next.visibility !== "face_to_face") ||
           (next.location === "courtyard" && ["behind_wall", "unknown_voice"].includes(next.visibility)));
        if (acrossCourtyardWall && calendarFor(next).wall.site === "blocked_courtyard") {
          throw new InvalidProposal("The blocked courtyard crack cannot pass the sachet");
        }
        break;
      }
      case "npc_learned":
        if (event.npc !== "pianpian" || next.visibility === "offstage" ||
            !event.fact.trim() || (event.source === "heard_from_player" && !playerAction)) {
          throw new InvalidProposal("Knowledge lacks a source");
        }
        assertVisible(event.fact, context, "fact");
        assertVisible(event.fact, { ...context, state: next }, "fact");
        break;
      case "npc_reflected":
        if (next.visibility === "offstage" || decision) throw new InvalidProposal("Absent character reflection");
        if (publicText.includes(event.observation)) throw new InvalidProposal("Private reflection in player prose");
        break;
      case "player_observed":
        if (!event.fact.trim() || decision?.succeeded === false) throw new InvalidProposal("Observation not earned");
        assertVisible(event.fact, context, "fact");
        assertVisible(event.fact, { ...context, state: next }, "fact");
        break;
      case "help_offered":
        if (next.relationships !== "none" || next.visibility === "offstage" || !playerAction) {
          throw new InvalidProposal("Player did not offer help");
        }
        break;
      case "help_considered":
        if (next.relationships !== "offered" || next.visibility === "offstage") {
          throw new InvalidProposal("No outstanding offer to consider");
        }
        break;
      case "plan_agreed":
        if (state.relationships !== "considering" || next.relationships !== "considering" ||
            next.visibility === "offstage" || !playerAction) {
          throw new InvalidProposal("Agreement needs both participants");
        }
        break;
      default:
        try {
          if (approvesEndingEvent(event, next, context, proposal)) break;
        } catch (error) {
          const reason = error instanceof ReconciliationProposalError ? `: ${error.reason}` : "";
          throw new InvalidProposal("Unestablished story outcome", `Unestablished story outcome (${event.type})${reason}`);
        }
        throw new InvalidProposal("Event is engine-owned or outside the current story scope",
          `Event is engine-owned or outside the current story scope (${event.type})`);
    }
    try { next = reduceEvent(next, event); }
    catch (error) {
      if (error instanceof InvalidCalendarEvent || error instanceof RangeError) {
        throw new InvalidProposal("Invalid calendar or scene transition",
          `Invalid calendar or scene transition (${event.type}): ${error.message}`);
      }
      throw error;
    }
    events.push(event);
    if (forward && (event.type === "player_observed" || (event.type === "scene_contact" && event.mode !== "offstage"))) reachedChoice = true;
  }
  if (forward && elapsed === 0 && !reachedChoice && proposal.response_point.type !== "npc_question_pending") {
    throw new InvalidProposal("No elapsed time or actual interruption was established");
  }
  if (!context.fate && shouldRollFate(next) &&
      /(?:翩翩|她).{0,12}(?:活下来|活了下来|生还|没能活|死了|身亡|病故|病亡|痊愈|咽气|必死|肯定没事)|[五5]成|一半.{0,4}(?:希望|机会)|50\s*%|(?:1|一)[—至到-](?:10|十)/u.test(publicText)) {
    throw new InvalidProposal("Fate is still unresolved");
  }
  if (next.visibility === "behind_wall" || next.visibility === "unknown_voice") {
    const unseenFace = /(?:她|翩翩|门内的人|墙后的人).{0,6}(?:垂眸|垂眼|低眉|抬起眼|眼圈.{0,2}红|眼神|眼眸|神色|脸上露出|侧脸|嘴角)/u;
    if (proposal.blocks.some(b => b.kind === "narration" && b.text.split(/[。！？\n]/u).some(sentence =>
      unseenFace.test(sentence) && !/看不见|看不清|无法看见|想起|回忆/u.test(sentence)))) {
      throw new InvalidProposal("Face is out of sight");
    }
  }
  // A move can also close a door or leave the character behind within this turn.
  assertVisible(publicText, { ...context, state: next });
  if (proposal.response_point.type === "npc_question_pending") {
    assertVisible(proposal.response_point.question, { ...context, state: next }, "response_point");
  }
  events.push({ type: "response_point_set", response_point: response.data });
  return { proposal, events, response: response.data };
}

export function projectBlocks(proposal: NarrativeProposal, context: StoryContext, id: string, state: WorldState): StoryBlock[] {
  const { turn_id, command, decision } = context;
  const blocks: Array<Omit<StoryBlock, "block_id" | "turn_id" | "candidate_id" | "seq">> = [];
  if (command.command_type === "player_action" || command.command_type === "ooc_question") {
    blocks.push({ kind: command.command_type === "player_action" ? "player_action" : "ooc_question", text: command.payload.text });
  }
  if (decision?.raw_roll != null) {
    const outcome = decision.succeeded ? "成功" : "失败";
    const disclosure = decision.source_disclosure ? decision.source_disclosure + " " : "";
    blocks.push({ kind: "decision_result", text: disclosure + `${decision.raw_roll} + ${decision.bonus} = ${decision.total}，难度 ${decision.difficulty_dc}，${outcome}。` });
  }
  for (const block of proposal.blocks) {
    let speaker: StoryBlock["speaker"];
    if (command.command_type !== "ooc_question" && block.speaker) {
      if (block.speaker === "pianpian" && state.visibility === "offstage") throw new InvalidProposal("Absent character speech");
      if (block.speaker === "unknown" || (block.speaker === "pianpian" && !state.identity_known)) {
        speaker = { display_name: "未知声源", identity_confirmed: false };
      } else {
        const display_name = block.speaker === "pianpian" ? "林翩翩" : block.speaker === "player" ? "方知宥" : "守卫";
        if (block.speaker === "player") throw new InvalidProposal("Narrator spoke for the player");
        speaker = { display_name, speaker_id: block.speaker, identity_confirmed: true };
      }
    }
    blocks.push({ kind: command.command_type === "ooc_question" ? "ooc_answer" : block.kind, text: block.text, ...(speaker ? { speaker } : {}) });
  }
  const edit = context.fact_edit;
  if (edit && !blocks.some(b => b.kind === edit.kind && b.text === edit.replacement &&
      b.speaker?.identity_confirmed === edit.speaker?.identity_confirmed &&
      b.speaker?.display_name === edit.speaker?.display_name)) {
    throw new InvalidProposal("Historical correction changed the speaker");
  }
  return blocks.map((block, seq) => StoryBlockSchema.parse({ ...block, block_id: `${id}_${seq}`, turn_id, candidate_id: id, seq }));
}
