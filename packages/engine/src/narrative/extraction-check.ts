import type { NarrativeProposal, StoryContext } from "@xueluo/contracts/internal";
import type { buildTurnPreset } from "./turn-preset.js";

export function missingTeachingDecision(proposal: NarrativeProposal, ctx: StoryContext, preset: ReturnType<typeof buildTurnPreset>) {
  if (!preset.eavesdropping_decision || proposal.decision || ctx.fate) return;
  return {
    reason: "extractor missed gate eavesdropping decision",
    correction: '本轮玩家已主动细听，且仍满足永定门教学条件。按 turn_preset.eavesdropping_decision 补齐 decision 和成败说明，events 填 []。不要代掷或写出结果。',
  };
}
