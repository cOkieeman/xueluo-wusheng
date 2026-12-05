import { ZodError } from "zod";
import type { GameRuntimePort, StreamEvent } from "@xueluo/contracts";
import type { GenerationStage, NarrativeProposal, StoryContext, Narrator, WorldEvent } from "@xueluo/contracts/internal";
import type { SqliteRepository, StoryTransaction } from "../storage/index.js";
import { approveNarrative, InvalidProposal, lockedTutorialProposal, projectBlocks } from "../domain/narrative.js";
import { approveCues } from "../domain/presentation.js";
import { displayBlocks } from "../domain/expression.js";
import { reduceEvents } from "../domain/reducer.js";
import { makeDecision, resolveFateRoll } from "../domain/rules.js";
import { finalizeEndingTurn } from "../domain/ending-turn.js";
import { ModelError } from "../providers/index.js";
import { summarizeZodIssues } from "../narrative/diagnostics.js";
import { storyHistoryCharacters } from "../narrative/writer.js";
import { ensureFateChoice } from "./fate.js";
import { decisionView, failure, GameRuntimeError, loadBranch, loadCandidate, loadDecision, loadTurn, readingResponse } from "./projection.js";
import { newId } from "./records.js";
import type { AttemptRow, BranchRow, CampaignRow, CandidateRow, DecisionRow, JobRow, TurnRow } from "./records.js";
import { emit, invalidateJob, queueJob, updateBranch, writeDomainEvents } from "./transitions.js";

interface ClaimedJob {
  job: JobRow;
  context: StoryContext;
  displayedResponse: StoryContext["state"]["response_point"];
  previewOnly: boolean;
}
interface Listener {
  campaignId: string;
  cursor: number;
  notify: (ev: StreamEvent) => void;
  active: boolean;
  busy: boolean;
  dirty: boolean;
}

function appendAttemptReason(attempt: AttemptRow, reason: string): string {
  const summary = reason.slice(0, 600);
  attempt.internal_reason = attempt.internal_reason ? attempt.internal_reason + "\n" + summary : summary;
  return summary;
}

function warnAttempt(attemptId: string, code: string, summary: string): void {
  console.warn(`[xueluo] ${attemptId} ${code} ${summary}`);
}

export async function recordRejectedProposal(repo: SqliteRepository, context: StoryContext, reason: string): Promise<boolean> {
  const { campaign_id, turn_id, generation_attempt_id } = context;
  const summary = await repo.transaction(async tx => {
    const attempt = await tx.get<AttemptRow>("attempts", campaign_id, generation_attempt_id);
    if (attempt?.status !== "running" || attempt.turn_id !== turn_id) return;
    const detail = appendAttemptReason(attempt, reason);
    await tx.put("attempts", campaign_id, generation_attempt_id, attempt);
    return detail;
  });
  if (!summary) return false;
  warnAttempt(generation_attempt_id, "INVALID_PROPOSAL", summary);
  return true;
}

export class JobRunner {
  private readonly controllers = new Map<string, AbortController>();
  private readonly listeners = new Set<Listener>();

  constructor(private readonly repo: SqliteRepository, private readonly narrator: Narrator) {}

  subscribe: GameRuntimePort["subscribeEvents"] = (campaignId, afterCursor, notify) => {
    const listener = { campaignId, cursor: afterCursor, notify, active: true, busy: false, dirty: false };
    this.listeners.add(listener);
    this.wake(campaignId);
    // Separate engine instances can share the same local database. Poll the durable local outbox
    // while subscribed so a peer's commit can also be observed.
    const timer = globalThis.setInterval(() => this.wake(campaignId), 250);
    return () => {
      listener.active = false;
      this.listeners.delete(listener);
      globalThis.clearInterval(timer);
    };
  };

  wake(campaignId: string): void {
    for (const listener of this.listeners) {
      if (listener.campaignId !== campaignId) continue;
      listener.dirty = true;
      if (!listener.busy) void this.deliver(listener);
    }
  }

  private notifyStage(claim: ClaimedJob, stage: GenerationStage): void {
    const { campaign_id, branch_id, turn_id, anchor_state, anchor_session } = claim.job;
    for (const listener of this.listeners) {
      if (!listener.active || listener.campaignId !== campaign_id) continue;
      try {
        listener.notify({
          cursor: Math.max(1, listener.cursor),
          campaign_id,
          branch_id,
          turn_id,
          state_version: anchor_state,
          session_revision: anchor_session,
          type: "turn_status",
          phase: "generating",
          stage,
        });
      } catch { /* A client callback cannot abort generation. */ }
    }
  }

  private async deliver(listener: Listener): Promise<void> {
    listener.busy = true;
    try {
      while (listener.active && listener.dirty) {
        listener.dirty = false;
        const events = await this.repo.transaction((tx) => tx.eventsAfter(listener.campaignId, listener.cursor));
        for (const event of events) {
          if (!listener.active) return;
          listener.cursor = event.cursor;
          try { listener.notify(event); } catch { /* A client callback cannot undo a commit. */ }
        }
      }
    } catch { /* The durable cursor remains replayable following a failed read. */ }
    finally { listener.busy = false; }
  }

  cancel(campaignId: string, turnId: string): void {
    this.controllers.get(campaignId + ":" + turnId)?.abort();
  }

  schedule(campaignId: string, turnId: string): void {
    void this.perform(campaignId, turnId).catch(() => this.wake(campaignId));
  }

  async recover(campaignId?: string): Promise<void> {
    const work = await this.repo.transaction(async (tx) => {
      const campaigns = campaignId ?
        [await tx.getCampaign<CampaignRow>(campaignId)].filter((row): row is CampaignRow => row !== null) :
        await tx.listCampaigns<CampaignRow>();
      const result: Array<[string, string]> = [];
      for (const campaign of campaigns) {
        const branch = await loadBranch(tx, campaign.campaign_id, campaign.active_branch_id);
        const turnId = branch.pending_turn_id;
        if (!turnId) continue;
        const job = await tx.get<JobRow>("jobs", campaign.campaign_id, turnId);
        if (!job || !["queued", "running", "needs_recovery"].includes(job.status)) continue;
        if (job.status === "running") await invalidateJob(tx, await loadTurn(tx, campaign.campaign_id, turnId), "needs_recovery");
        result.push([campaign.campaign_id, turnId]);
      }
      return result;
    });
    for (const [cid, tid] of work) this.schedule(cid, tid);
  }

  private async claim(campaignId: string, turnId: string): Promise<ClaimedJob | null> {
    return this.repo.transaction(async (tx) => {
      const campaign = await tx.getCampaign<CampaignRow>(campaignId);
      const job = await tx.get<JobRow>("jobs", campaignId, turnId);
      if (!campaign || !job || !["queued", "needs_recovery"].includes(job.status) ||
          campaign.active_branch_id !== job.branch_id || campaign.session_revision !== job.anchor_session) return null;
      const branch = await loadBranch(tx, campaignId, job.branch_id);
      if (branch.state_version !== job.anchor_state || branch.pending_turn_id !== turnId) return null;
      const turn = await loadTurn(tx, campaignId, turnId);
      const generation_attempt_id = newId("attempt_");
      const attempt: AttemptRow = { campaign_id: campaignId, generation_attempt_id, job_id: job.job_id, turn_id: turnId, status: "running" };
      const decision = await loadDecision(tx, campaignId, turn);
      const history: StoryContext["history"] = [];
      const previousId = turn.parent_history.at(-1);
      const previous = previousId ? await loadCandidate(tx, campaignId, previousId) : null;
      let remaining = storyHistoryCharacters;
      for (let i = turn.parent_history.length - 1, oldest = Math.max(0, i - 31); i >= oldest && remaining > 0; i--) {
        const candidate = i === turn.parent_history.length - 1 ? previous! : await loadCandidate(tx, campaignId, turn.parent_history[i]!);
        const blocks = displayBlocks(branch, candidate);
        remaining -= blocks.reduce((total, block) => total + block.text.length, 0);
        history.unshift(...blocks);
      }
      const state = turn.parent_state;
      const shared = new Set([...state.facts, ...(state.shared_knowledge ?? [])]);
      const unattributed = [...new Set(Object.values(state.knowledge).flat())].filter(fact => !shared.has(fact));
      const previouslyDisclosed = await tx.disclosedLegacyKnowledge(campaignId, turn.parent_history, unattributed);
      job.attempt_id = generation_attempt_id;
      job.token = newId("claim_");
      job.status = "running";
      if (turn.phase === "accepted") turn.phase = "generating";
      // Claiming changes the displayed phase but leaves the same player controls valid.
      await tx.put("jobs", campaignId, job.job_id, job);
      await tx.put("attempts", campaignId, generation_attempt_id, attempt);
      await tx.put("turns", campaignId, turnId, turn);
      await updateBranch(tx, campaign, branch);
      await emit(tx, campaign, branch, "turn_status", turn);
      const displayedResponse = await readingResponse(tx, branch, turn.parent_history, previous, turn.parent_state.response_point);
      return { job, displayedResponse, previewOnly: job.mode === "regenerate" && turn.adopted_id !== null, context: {
        story_version: campaign.story_version, campaign_id: campaignId, branch_id: branch.branch_id, turn_id: turnId,
        generation_attempt_id, state_version: branch.state_version, session_revision: campaign.session_revision,
        command: turn.command, state, history,
        ...(previouslyDisclosed.length ? { previously_disclosed: previouslyDisclosed.slice(-1000) } : {}),
        ...(turn.fact_edit ? { fact_edit: turn.fact_edit } : {}),
        ...(decision?.raw_roll != null ? { decision: decisionView(decision) } : {}),
        ...(turn.fate?.raw_roll != null ? { fate: { survived: resolveFateRoll(turn.fate.raw_roll) === "survives" } } : {}),
      } };
    });
  }

  private async withClaim(claim: ClaimedJob, work: (tx: StoryTransaction, campaign: CampaignRow, branch: BranchRow, turn: TurnRow, job: JobRow, attempt: AttemptRow) => Promise<void>): Promise<void> {
    const { campaign_id, turn_id, branch_id, token, anchor_state, anchor_session } = claim.job;
    await this.repo.transaction(async (tx) => {
      const campaign = await tx.getCampaign<CampaignRow>(campaign_id);
      const job = await tx.get<JobRow>("jobs", campaign_id, turn_id);
      if (!campaign || !job || job.status !== "running" || job.token !== token ||
          campaign.active_branch_id !== branch_id || campaign.session_revision !== anchor_session) return;
      const branch = await loadBranch(tx, campaign_id, branch_id);
      if (branch.state_version !== anchor_state || branch.pending_turn_id !== turn_id) return;
      const turn = await loadTurn(tx, campaign_id, turn_id);
      const attempt = await tx.get<AttemptRow>("attempts", campaign_id, claim.context.generation_attempt_id);
      if (!attempt || attempt.status !== "running") return;
      await work(tx, campaign, branch, turn, job, attempt);
    });
  }

  private async perform(campaignId: string, turnId: string): Promise<void> {
    const claim = await this.claim(campaignId, turnId);
    if (!claim) return;
    this.wake(campaignId);
    const key = campaignId + ":" + turnId;
    const controller = new AbortController();
    this.controllers.set(key, controller);
    try {
      const candidateId = newId("result_");
      const prepare = (proposal: NarrativeProposal) => {
        const planned = finalizeEndingTurn(claim.context, approveNarrative(claim.context, proposal));
        if (claim.previewOnly && planned.proposal.decision) throw new InvalidProposal("Regeneration cannot reopen a committed decision");
        const resultState = reduceEvents(claim.context.state, planned.events);
        const blocks = projectBlocks(planned.proposal, claim.context, candidateId, resultState);
        return { proposal, planned, blocks };
      };
      const checked: { result?: ReturnType<typeof prepare> } = {};
      let accepted: ReturnType<typeof prepare>;
      try {
        const tutorial = claim.context.fact_edit ? undefined : lockedTutorialProposal(claim.context.decision);
        const proposed: NarrativeProposal = claim.context.fate ? {
          blocks: [{ kind: "narration", text: claim.context.fate.survived
            ? "过了几日，她的病势终于稳住了。" : "后来得了确讯，她没有熬过这场病。" }],
          events: [], sources: ["00§2.5"], response_point: { type: "free_action" },
        } : tutorial ?? await this.narrator.propose({
          ...claim.context, state: { ...claim.context.state, response_point: claim.displayedResponse },
        }, controller.signal, proposal => { checked.result = prepare(proposal); }, stage => this.notifyStage(claim, stage));
        // Fixed or injected narrators may not call the validation hook.
        accepted = checked.result?.proposal === proposed ? checked.result : prepare(proposed);
      } catch (error) {
        await this.failJob(claim, error, "Narration");
        return;
      }
      const { planned, blocks } = accepted;
      let resumeLockedDecision = false;
      await this.withClaim(claim, async (tx, campaign, branch, turn, job, attempt) => {
        if (planned.proposal.decision) {
          const raw = planned.proposal.decision;
          const row: DecisionRow = {
            ...makeDecision(newId("decision_"), turnId, raw, branch.state.player_specialty),
            campaign_id: campaignId, branch_id: branch.branch_id, proposal: raw,
          };
          const preview: CandidateRow = {
            campaign_id: campaignId, branch_id: branch.branch_id, turn_id: turnId, candidate_id: candidateId,
            blocks, cues: [], events: [], result_state: null, kind: "decision_preview", ever_adopted: false,
          };
          turn.decision_id = row.decision_id;
          turn.preview_id = candidateId;
          turn.phase = branch.state.player_specialty === null ? "needs_character_setup" : "awaiting_decision_confirmation";
          turn.response_point = { type: "decision_confirmation", decision_id: row.decision_id };
          await tx.put("decisions", campaignId, row.decision_id, row);
          await tx.put("candidates", campaignId, candidateId, preview);
          await this.finish(tx, campaign, branch, turn, job, attempt, "turn_status");
          if (turn.replay_decision_id) {
            const prior = await tx.get<DecisionRow>("decisions", campaignId, turn.replay_decision_id);
            const sameStakes = prior?.action_summary === row.action_summary && prior.success_stakes === row.success_stakes &&
              prior.failure_stakes === row.failure_stakes;
            if (prior?.raw_roll != null && sameStakes && prior.proposal.kind === raw.kind &&
                prior.difficulty_dc === row.difficulty_dc && prior.specialty_key === row.specialty_key && prior.bonus === row.bonus) {
              const locked: DecisionRow = {
                ...row, status: "rolled_locked", raw_roll: prior.raw_roll, total: prior.total,
                succeeded: prior.succeeded, roll_source: prior.roll_source, source_disclosure: prior.source_disclosure,
              };
              await tx.put("decisions", campaignId, row.decision_id, locked);
              turn.phase = "decision_locked_pending_narration";
              await queueJob(tx, campaign, branch, turn, "decision_result");
              resumeLockedDecision = true;
            }
          }
          return;
        }
        const previewOnly = claim.previewOnly;
        const resultState = reduceEvents(turn.parent_state, planned.events);
        const cueVersion = branch.state_version + (planned.events.length > 0 ? 1 : 0);
        const candidate: CandidateRow = {
          campaign_id: campaignId, branch_id: branch.branch_id, turn_id: turnId, candidate_id: candidateId,
          blocks, cues: approveCues(planned.proposal, claim.context, blocks, cueVersion, resultState),
          events: planned.events, result_state: resultState, kind: "result", ever_adopted: !previewOnly,
        };
        await tx.put("candidates", campaignId, candidateId, candidate);
        branch.pending_turn_id = null;
        turn.phase = "committed";
        if (!previewOnly) {
          if (planned.events.length) branch.state_version++;
          branch.state = resultState;
          branch.head_turn_id = turnId;
          branch.history = [...turn.parent_history, candidateId];
          turn.response_point = planned.response;
          turn.adopted_id = candidateId;
          const decision = await loadDecision(tx, campaignId, turn);
          if (decision?.status === "rolled_locked") {
            decision.status = "resolved";
            await tx.put("decisions", campaignId, decision.decision_id, decision);
          }
          await writeDomainEvents(tx, branch, turn, candidate, planned.events);
        }
        await this.finish(tx, campaign, branch, turn, job, attempt, previewOnly ? "turn_status" : "turn_committed");
        if (!previewOnly) await ensureFateChoice(tx, campaign, branch);
      });
      if (resumeLockedDecision) this.schedule(campaignId, turnId);
    } catch (error) {
      // If the transaction failed before COMMIT, expose a recoverable failure. After COMMIT
      // the token is already retired, so failJob leaves the committed result in place.
      await this.failJob(claim, error, "Commit");
    } finally {
      if (this.controllers.get(key) === controller) this.controllers.delete(key);
      this.wake(campaignId);
    }
  }

  private async finish(tx: StoryTransaction, campaign: CampaignRow, branch: BranchRow, turn: TurnRow,
    job: JobRow, attempt: AttemptRow, notice: StreamEvent["type"]): Promise<void> {
    campaign.session_revision++;
    job.status = "succeeded";
    job.token = null;
    attempt.status = "succeeded";
    await this.persistFinish(tx, campaign, branch, turn, job, attempt, notice);
  }

  private async failJob(claim: ClaimedJob, error: unknown, stage: "Narration" | "Commit"): Promise<void> {
    const external = error && typeof error === "object" && "code" in error ? error.code : undefined;
    const code = error instanceof GameRuntimeError ? error.detail.code :
      error instanceof InvalidProposal || external === "INVALID_PROPOSAL" ? "INVALID_PROPOSAL" :
      external === "MODEL_NOT_CONFIGURED" || external === "MODEL_NETWORK_ERROR" ? external : "GENERATION_FAILED";
    let summary: string | undefined;
    await this.withClaim(claim, async (tx, campaign, branch, turn, job, attempt) => {
      if (code === "INVALID_PROPOSAL" || code === "GENERATION_FAILED") {
        // These messages originate in engine validation. Never record arbitrary
        // provider, transport, filesystem or SQLite exception text.
        const reason = error instanceof InvalidProposal ? error.internalReason :
          error instanceof ModelError && error.internalReason ? error.internalReason :
          error instanceof ZodError ? `${stage} schema: ${summarizeZodIssues(error.issues)}` :
          `${stage} failed with an unexpected error`;
        summary = appendAttemptReason(attempt, reason);
      }
      campaign.session_revision++;
      turn.phase = claim.previewOnly ? "committed" : "failed";
      if (claim.previewOnly) branch.pending_turn_id = null;
      turn.error = failure(code, campaign, branch);
      job.status = "failed";
      job.token = null;
      attempt.status = "failed";
      await this.persistFinish(tx, campaign, branch, turn, job, attempt, "turn_status");
    });
    if (summary) warnAttempt(claim.context.generation_attempt_id, code, summary);
  }

  private async persistFinish(tx: StoryTransaction, campaign: CampaignRow, branch: BranchRow, turn: TurnRow,
    job: JobRow, attempt: AttemptRow, notice: StreamEvent["type"]): Promise<void> {
    const cid = campaign.campaign_id;
    await tx.put("turns", cid, turn.turn_id, turn);
    await tx.put("jobs", cid, job.job_id, job);
    await tx.put("attempts", cid, attempt.generation_attempt_id, attempt);
    await updateBranch(tx, campaign, branch);
    await emit(tx, campaign, branch, notice, turn);
  }
}
