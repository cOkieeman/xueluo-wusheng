import type { NarrativeProposal, StoryContext } from "@xueluo/contracts/internal";
import type { buildTurnPreset } from "./turn-preset.js";

export function missingTeachingDecision(proposal: NarrativeProposal, ctx: StoryContext, preset: ReturnType<typeof buildTurnPreset>) {
  if (!preset.eavesdropping_decision || proposal.decision || ctx.fate) return;
  return {
    reason: "extractor missed gate eavesdropping decision",
    correction: '本轮玩家已主动细听，且仍满足永定门教学条件。按 turn_preset.eavesdropping_decision 补齐 decision 和成败说明，events 填 []。不要代掷或写出结果。',
  };
}

export function missingGateRiskDecision(proposal: NarrativeProposal, preset: ReturnType<typeof buildTurnPreset>) {
  if (!preset.gate_risk || proposal.decision) return;
  return {
    reason: "extractor missed ordinary gate risk decision",
    correction: '明确的抹雪蒙混或从阻拦中脱身须先判定。用普通 decision 写本次尝试及成败后果，events 填 []，不得直接结算。',
  };
}
