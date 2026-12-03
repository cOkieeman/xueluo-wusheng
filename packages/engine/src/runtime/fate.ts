import type { CommandType, PlayerCommand, RuntimeErrorDto } from "@xueluo/contracts";
import type { StoryTransaction } from "../storage/index.js";
import { shouldRollFate } from "../domain/ending.js";
import { drawFateRoll } from "../domain/rules.js";
import { newId, type BranchRow, type CampaignRow, type TurnRow } from "./records.js";
import { emit, newTurn, queueJob, updateBranch } from "./transitions.js";

export function publicFate(turn: TurnRow) {
  if (!turn.fate || turn.phase === "committed") return undefined;
  const record = turn.fate;
  return { decision_id:record.decision_id, turn_id:turn.turn_id, prompt:"这一下，看运气。" as const,
    status:record.raw_roll !== null ? "locked" as const : record.self_roll ? "awaiting_player_roll" as const : "awaiting_choice" as const };
}

export function fateCommands(turn: TurnRow): CommandType[] {
  if (turn.phase === "failed" || turn.phase === "stopped") return ["regenerate_latest","backtrack_to_turn","activate_branch"];
  if (turn.phase !== "awaiting_decision_confirmation") return ["stop_generation","backtrack_to_turn","activate_branch"];
  if (turn.fate?.raw_roll != null) return ["confirm_decision_gm_roll","backtrack_to_turn","activate_branch"];
  return turn.fate?.self_roll ? ["submit_player_roll","backtrack_to_turn","activate_branch"] :
    ["confirm_decision_gm_roll","choose_player_self_roll","submit_player_roll","backtrack_to_turn","activate_branch"];
}

export async function ensureFateChoice(tx: StoryTransaction, campaign: CampaignRow, branch: BranchRow): Promise<void> {
  if (!shouldRollFate(branch.state)) return;
  const locked = await tx.lockedFate(campaign.campaign_id);
  if (branch.pending_turn_id) {
    const pending = await tx.get<TurnRow>("turns", campaign.campaign_id, branch.pending_turn_id);
    if (pending?.phase === "awaiting_decision_confirmation" && pending.fate && pending.fate.raw_roll === null && locked) {
      pending.fate = locked;
      pending.response_point = { type: "decision_confirmation", decision_id: locked.decision_id };
      await tx.put("turns", campaign.campaign_id, pending.turn_id, pending);
    }
    return;
  }
  const turn = newTurn(branch, {
    operation_id:newId("fate_action_"), campaign_id:campaign.campaign_id, branch_id:branch.branch_id,
    expected_state_version:branch.state_version, expected_session_revision:campaign.session_revision,
    command_type:"continue_narration",payload:{},
  }, "awaiting_decision_confirmation");
  // This single story event has one identifier throughout the campaign, including a fork taken before the roll.
  turn.fate = locked ?? { decision_id: "fate_departure", rule_ref: "00§2.5", self_roll: false, raw_roll: null, source: null };
  turn.response_point = {type:"decision_confirmation",decision_id:turn.fate.decision_id};
  campaign.session_revision++;
  branch.pending_turn_id = turn.turn_id;
  await tx.put("turns",campaign.campaign_id,turn.turn_id,turn);
  await updateBranch(tx,campaign,branch);
  await emit(tx,campaign,branch,"turn_status",turn);
}

export async function handleFateRoll(
  tx: StoryTransaction, campaign: CampaignRow, branch: BranchRow, turn: TurnRow, command: PlayerCommand,
  reject: (code: RuntimeErrorDto["code"]) => never,
): Promise<{ turn:TurnRow; scheduled?:string }> {
  const id = campaign.campaign_id;
  const fate = turn.fate!;
  if (!("decision_id" in command.payload) || command.payload.decision_id !== fate.decision_id ||
      (command.turn_id && command.turn_id !== turn.turn_id)) return reject("FORBIDDEN");
  if (turn.phase !== "awaiting_decision_confirmation") return reject(fate.raw_roll === null ? "FORBIDDEN" : "DECISION_ALREADY_RESOLVED");
  if (command.command_type === "choose_player_self_roll") {
    if (fate.raw_roll !== null || fate.self_roll) return reject("FORBIDDEN");
    fate.self_roll = true;
    campaign.session_revision++;
    await tx.put("turns",id,turn.turn_id,turn);
    await updateBranch(tx,campaign,branch);
    await emit(tx,campaign,branch,"turn_status",turn);
    return {turn};
  }
  if (command.command_type !== "confirm_decision_gm_roll" && command.command_type !== "submit_player_roll") return reject("FORBIDDEN");
  const prior = await tx.lockedFate(id);
  if (prior && command.command_type === "submit_player_roll") return reject("DECISION_ALREADY_RESOLVED");
  if (!prior && fate.self_roll && command.command_type !== "submit_player_roll") return reject("FORBIDDEN");
  fate.raw_roll = prior?.raw_roll ?? (command.command_type === "submit_player_roll" ? command.payload.raw_roll : drawFateRoll());
  fate.source = prior?.source ?? (command.command_type === "submit_player_roll" ? "player" : "gm");
  turn.phase = "decision_locked_pending_narration";
  // queueJob persists the turn and its immutable roll now. It starts narration only after COMMIT.
  await queueJob(tx,campaign,branch,turn,"decision_result");
  return {turn,scheduled:turn.turn_id};
}
