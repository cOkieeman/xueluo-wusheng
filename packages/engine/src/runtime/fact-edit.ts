import type { PlayerCommand } from "@xueluo/contracts";
import type { WorldEvent } from "@xueluo/contracts/internal";
import { reduceEvents } from "../domain/reducer.js";
import { preservesAuthoredWords } from "../domain/expression.js";
import type { StoryTransaction } from "../storage/index.js";
import { inheritExpressionRevisions } from "./expression.js";
import { failure, GameRuntimeError, loadCandidate, loadDecision, loadTurn } from "./projection.js";
import { newId, type BranchRow, type CampaignRow, type CandidateRow, type TurnRow } from "./records.js";
import { emit, newTurn, queueJob, writeDomainEvents } from "./transitions.js";

export async function editFromHistory(tx: StoryTransaction, campaign: CampaignRow, branch: BranchRow,
  prefix: { candidate: CandidateRow; history: string[] }, edit: Extract<PlayerCommand, { command_type: "edit_fact" | "revise_expression" }>,
  blockId: string | undefined): Promise<{ turn: TurnRow; scheduled: string }> {
  if (!edit.payload.text.trim()) throw new GameRuntimeError(failure("INVALID_INPUT", campaign, branch));
  const { candidate, history } = prefix;
  const cid = campaign.campaign_id;
  const source = await loadTurn(tx, cid, candidate.turn_id);
  const original = source.command;
  if (source.fate || !["player_action", "continue_narration", "fast_forward"].includes(original.command_type)) {
    throw new GameRuntimeError(failure("FORBIDDEN", campaign, branch));
  }
  const block = blockId ? candidate.blocks.find(b => b.block_id === blockId) :
    candidate.blocks.find(b => b.kind === "player_action") ?? candidate.blocks.find(b => b.kind === "narration");
  if (!block || !["player_action", "narration", "dialogue"].includes(block.kind) ||
      block.text === edit.payload.text || !preservesAuthoredWords(block.text, edit.payload.text)) {
    throw new GameRuntimeError(failure("FORBIDDEN", campaign, branch));
  }
  const priorHistory = history.slice(0, -1);
  const priorId = priorHistory.at(-1);
  const prior = priorId ? await loadCandidate(tx, cid, priorId) : null;
  const state = prior?.result_state ?? branch.base_state;
  if (state.ending?.phase === "finished") throw new GameRuntimeError(failure("FORBIDDEN", campaign, branch));
  const target: BranchRow = {
    ...branch, branch_id: newId("route_"), parent_branch_id: branch.branch_id, fork_turn_id: source.turn_id,
    label: "事实改写", state, state_version: 0, history: priorHistory,
    head_turn_id: prior?.turn_id ?? null, pending_turn_id: null,
  };
  inheritExpressionRevisions(branch, target);
  const originalDecision = await loadDecision(tx, cid, source);
  // A specialty chosen during this check is a separate committed control event.
  const specialty = source.parent_state.player_specialty;
  const setup: WorldEvent[] = !state.player_specialty && specialty ? [{ type: "specialty_selected", specialty }] : [];
  if (setup.length) {
    target.state = reduceEvents(state, setup);
    target.state_version++;
  }
  const command = {
    ...original, campaign_id: cid, branch_id: target.branch_id, operation_id: edit.operation_id,
    turn_id: undefined, expected_state_version: target.state_version, expected_session_revision: campaign.session_revision,
  };
  const replay = newTurn(target, block.kind === "player_action"
    ? { ...command, command_type: "player_action", payload: { text: edit.payload.text } } : command, "accepted");
  if (block.kind === "narration" || block.kind === "dialogue") {
    if (originalDecision?.rule_ref === "00§5.1") throw new GameRuntimeError(failure("FORBIDDEN", campaign, branch));
    replay.fact_edit = {
      candidate_id: candidate.candidate_id, block_id: block.block_id,
      kind: block.kind, original: block.text, replacement: edit.payload.text, speaker: block.speaker,
    };
  }
  if (originalDecision?.raw_roll != null) {
    replay.replay_decision_id = originalDecision.decision_id;
    if (replay.fact_edit) {
      const copy = { ...originalDecision, decision_id: newId("decision_"), turn_id: replay.turn_id, branch_id: target.branch_id };
      replay.decision_id = copy.decision_id;
      await tx.put("decisions", cid, copy.decision_id, copy);
    }
  }
  campaign.active_branch_id = target.branch_id;
  await queueJob(tx, campaign, target, replay, "action");
  await writeDomainEvents(tx, target, replay, null, setup);
  await emit(tx, campaign, target, "branch_changed", replay);
  return { turn: replay, scheduled: replay.turn_id };
}
