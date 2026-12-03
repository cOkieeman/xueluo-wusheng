import { PendingDecisionSchema, PlayerSnapshotSchema, TurnDetailSchema, RuntimeErrorSchema } from "@xueluo/contracts";
import type { CommandType, PendingDecision, RuntimeErrorDto, PlayerSnapshot, TurnDetail } from "@xueluo/contracts";
import type { StoryTransaction } from "../storage/index.js";
import type { BranchRow, CampaignRow, CandidateRow, DecisionRow, JobRow, TurnRow } from "./records.js";
import { projectStage } from "../domain/stage.js";
import { displayBlocks, displayResponsePoint } from "../domain/expression.js";
import { fateCommands, publicFate } from "./fate.js";

import { canFastForward } from "../domain/fast-forward.js";

const messages: Record<RuntimeErrorDto["code"], string> = {
  STATE_CONFLICT: "存档已更新，请同步本局进度。", TURN_IN_PROGRESS: "当前回合还有待处理事项。",
  DECISION_ALREADY_RESOLVED: "这次判定的骰值已经锁定。", INVALID_PROPOSAL: "本次主持提案无法采用，可以重新生成。",
  GENERATION_FAILED: "本次生成中断，可以恢复当前回合。", FORBIDDEN: "当前场景不允许该操作。",
  UNSUPPORTED_OPERATION: "此操作尚未开放。", IDEMPOTENCY_PAYLOAD_MISMATCH: "同一操作编号已用于其他命令。",
  MODEL_NOT_CONFIGURED: "请配置模型连接。", MODEL_NETWORK_ERROR: "模型连接失败，请检查设置后重试。",
  INVALID_INPUT: "输入不符合当前操作要求。", NOT_FOUND: "找不到指定的游玩记录。",
  INVALID_ARCHIVE: "无法验证或解锁这份存档。", STORAGE_ERROR: "暂时无法读写存档，请重新查询状态。",
};
export function failure(code: RuntimeErrorDto["code"], campaign?: CampaignRow, branch?: BranchRow): RuntimeErrorDto {
  const model = code === "MODEL_NOT_CONFIGURED" || code === "MODEL_NETWORK_ERROR";
  const generation = code === "INVALID_PROPOSAL" || code === "GENERATION_FAILED";
  const retryable = model || generation || code === "STATE_CONFLICT" || code === "STORAGE_ERROR";
  return RuntimeErrorSchema.parse({
    code, message: messages[code], retryable,
    recovery: model ? "model_config" : generation ? "get_turn" : retryable ? "get_player_state" : "none",
    ...(campaign && branch ? { state_version: branch.state_version, session_revision: campaign.session_revision } : {}),
  });
}

export class GameRuntimeError extends Error {
  constructor(readonly detail: RuntimeErrorDto) {
    super(detail.message);
    this.name = "GameRuntimeError";
  }
}
export function missing(): never { throw new GameRuntimeError(failure("NOT_FOUND")); }
export async function loadCampaign(tx: StoryTransaction, campaignId: string): Promise<CampaignRow> {
  return await tx.getCampaign<CampaignRow>(campaignId) ?? missing();
}
export async function loadBranch(tx: StoryTransaction, campaignId: string, branchId: string): Promise<BranchRow> {
  return await tx.get<BranchRow>("branches", campaignId, branchId) ?? missing();
}
export async function loadTurn(tx: StoryTransaction, campaignId: string, turnId: string): Promise<TurnRow> {
  return await tx.get<TurnRow>("turns", campaignId, turnId) ?? missing();
}
export async function loadCandidate(tx: StoryTransaction, campaignId: string, candidateId: string): Promise<CandidateRow> {
  return await tx.get<CandidateRow>("candidates", campaignId, candidateId) ?? missing();
}
export async function readingResponse(tx: StoryTransaction, branch: BranchRow, history: string[],
  latest: CandidateRow | null, point: PlayerSnapshot["response_point"]) {
  if (point.type !== "npc_question_pending" || !branch.expression_revisions?.length) return point;
  let source = latest;
  let index = history.length - (latest ? 2 : 1);
  // An out-of-character exchange leaves the earlier in-story question open.
  while ((!source || source.blocks.some(block => block.kind === "ooc_answer")) && index >= 0) {
    source = await loadCandidate(tx, branch.campaign_id, history[index--]!);
  }
  return displayResponsePoint(branch, source, point);
}
export async function loadDecision(tx: StoryTransaction, campaignId: string, turn: TurnRow | null): Promise<DecisionRow | null> {
  return turn?.decision_id ? await tx.get<DecisionRow>("decisions", campaignId, turn.decision_id) ?? missing() : null;
}
export function decisionView(row: DecisionRow): PendingDecision {
  const { campaign_id, branch_id, proposal, ...result } = row;
  return PendingDecisionSchema.parse(result);
}

const normal: CommandType[] = ["player_action", "ooc_question"];
function allowed(branch: BranchRow, turn: TurnRow | null, decision: DecisionRow | null): CommandType[] {
  if (branch.pending_turn_id && turn) {
    if (turn.fate) return fateCommands(turn);
    if (turn.phase === "needs_character_setup") return ["select_specialty", "player_action"];
    if (turn.phase === "awaiting_decision_confirmation") {
      return decision?.status === "awaiting_player_roll" ? ["submit_player_roll", "cancel_decision"] :
        ["confirm_decision_gm_roll", "choose_player_self_roll", "submit_player_roll", "cancel_decision", "player_action"];
    }
    if (turn.phase === "failed" || turn.phase === "stopped") {
      const recovery: CommandType[] = ["regenerate_latest", "backtrack_to_turn", "activate_branch"];
      if (!decision || decision.raw_roll === null) recovery.push("player_action");
      return recovery;
    }
    return ["stop_generation", "backtrack_to_turn", "activate_branch"];
  }
  if (branch.state.ending?.outcome) {
    const phase = branch.state.ending.phase;
    const actions: CommandType[] = ["ooc_question", "backtrack_to_turn", "activate_branch", "edit_fact", "revise_expression"];
    if (turn?.fate && turn.branch_id === branch.branch_id) actions.push("regenerate_latest");
    if (phase === "reconciliation" || phase === "announced" && branch.state.ending.zhiyou_alive) actions.unshift("player_action");
    if (phase === "afterword" || phase === "announced") actions.unshift("continue_narration");
    return actions;
  }
  if (branch.state.ending?.zhiyou_alive === false) return ["continue_narration", "ooc_question", "backtrack_to_turn", "activate_branch"];
  if (branch.state.intro_pending) return ["confirm_intro", "skip_intro", ...normal];
  if (branch.state.response_point.type === "ended_or_epilogue") return ["ooc_question", "backtrack_to_turn", "activate_branch"];
  const actions = [...normal];
  if (canFastForward(branch.state)) actions.push("fast_forward");
  if (branch.state.response_point.type === "continue_allowed") actions.push("continue_narration");
  if (branch.head_turn_id) {
    if (turn?.branch_id === branch.branch_id && ["player_action", "ooc_question", "continue_narration", "fast_forward"].includes(turn.command.command_type)) {
      actions.push("regenerate_latest");
    }
    actions.push("adopt_candidate", "backtrack_to_turn", "activate_branch", "edit_fact", "revise_expression");
  }
  return actions;
}

export async function snapshot(tx: StoryTransaction, campaign: CampaignRow, branch: BranchRow): Promise<PlayerSnapshot> {
  const campaignId = campaign.campaign_id;
  const turnId = branch.pending_turn_id ?? branch.head_turn_id;
  const turn = turnId ? await loadTurn(tx, campaignId, turnId) : null;
  const pendingRow = branch.pending_turn_id ? await loadDecision(tx, campaignId, turn) : null;
  const decision = pendingRow && pendingRow.status !== "resolved" && pendingRow.status !== "cancelled_before_confirm" ? pendingRow : null;
  const preview = decision && turn?.preview_id && turn.phase !== "needs_character_setup" ?
    await loadCandidate(tx, campaignId, turn.preview_id) : null;
  const lastId = branch.history.at(-1);
  const latest = lastId ? await loadCandidate(tx, campaignId, lastId) : null;
  const seen = new Set(await tx.listExposures(campaignId));
  const eventCursor = await tx.latestCursor(campaignId);
  const approved = latest?.cues ?? [];
  const stage = projectStage(branch.state, approved);
  const cues = approved.filter((cue) => (cue.channel !== "cg" || !seen.has(cue.asset_id)) &&
    ((cue.channel !== "character_stage" && cue.asset_id !== "cg_06") ||
      (branch.state.visibility === "face_to_face" && branch.state.identity_known)))
    .map((cue) => ({ ...cue, branch_id: branch.branch_id, state_version: branch.state_version }));
  const fate = branch.pending_turn_id && turn ? publicFate(turn) : undefined;
  const response: PlayerSnapshot["response_point"] = fate ? { type: "decision_confirmation", decision_id: fate.decision_id } : decision && turn?.phase === "awaiting_decision_confirmation" ?
    { type: "decision_confirmation", decision_id: decision.decision_id } : branch.state.response_point;
  const { updated_at, ...publicCampaign } = campaign;
  return PlayerSnapshotSchema.parse({
    ...publicCampaign, branch_id: branch.branch_id, state_version: branch.state_version, turn_id: turnId,
    turn_phase: turn?.phase ?? null, response_point: await readingResponse(tx, branch, branch.history, latest, response), scene_meta: branch.state.scene,
    intro_pending: branch.state.intro_pending, specialty: branch.state.player_specialty,
    pending_decision: decision && turn?.phase !== "needs_character_setup" ? decisionView(decision) : null,
    ...(fate ? { pending_fate: fate } : {}),
    allowed_commands: allowed(branch, turn, decision), latest_blocks: preview?.blocks ?? (latest ? displayBlocks(branch,latest) : []),
    ...(branch.state.ending?.outcome && branch.state.ending.phase !== "playing"
      ? { ending: { outcome: branch.state.ending.outcome, phase: branch.state.ending.phase } } : {}),
    stage, seen_cg_asset_ids: [...seen], cues: branch.pending_turn_id ? [] : cues, event_cursor: eventCursor,
  });
}

export async function turnDetail(tx: StoryTransaction, campaign: CampaignRow, turn: TurnRow): Promise<TurnDetail> {
  const campaignId = campaign.campaign_id;
  const active = await loadBranch(tx, campaignId, campaign.active_branch_id);
  const rows = (await tx.list<CandidateRow>("candidates", campaignId)).filter(row => row.turn_id === turn.turn_id);
  const branch = active.branch_id === turn.branch_id || rows.some(row => active.history.includes(row.candidate_id))
    ? active : await loadBranch(tx, campaignId, turn.branch_id);
  const adopted = rows.find(row => branch.history.includes(row.candidate_id));
  const job = await tx.get<JobRow>("jobs", campaignId, turn.turn_id);
  const decision = await loadDecision(tx, campaignId, turn);
  return TurnDetailSchema.parse({
    campaign_id: campaignId, branch_id: turn.branch_id, turn_id: turn.turn_id, phase: turn.phase,
    job_status: job?.status ?? null, decision: decision && turn.phase !== "needs_character_setup" ? decisionView(decision) : null,
    ...(turn.fate && turn.phase !== "committed" ? { pending_fate: publicFate(turn) } : {}),
    candidates: rows.filter((row) => row.kind === "result" || turn.phase !== "needs_character_setup")
      .map((row) => ({ candidate_id: row.candidate_id, adopted: branch.history.includes(row.candidate_id), blocks: displayBlocks(branch,row) })),
    response_point: await readingResponse(tx, branch, adopted ? [...turn.parent_history,adopted.candidate_id] : turn.parent_history, adopted ?? null,
      turn.phase === "committed" && adopted?.result_state ? adopted.result_state.response_point : turn.response_point),
    error: turn.error,
  });
}

