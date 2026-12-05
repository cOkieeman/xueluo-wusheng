import { PresentationCueSchema } from "@xueluo/contracts";
import type { PresentationCue, StoryBlock } from "@xueluo/contracts";
import type { NarrativeProposal, StoryContext, WorldState } from "@xueluo/contracts/internal";
import { illustrations, possibleIllustrations, supportsIllustration, type IllustrationId } from "./scene-illustrations.js";

const expressions = new Set([1, 3, 6, 7, 8, 9, 10, 11, 14, 15]);

export function approveCues(proposal: NarrativeProposal, context: StoryContext, blocks: StoryBlock[], version: number, state: WorldState): PresentationCue[] {
  const { campaign_id, branch_id, turn_id } = context;
  const anchor = blocks.at(-1);
  if (!anchor || context.command.command_type === "ooc_question") return [];
  const base = {
    campaign_id, branch_id, turn_id, state_version: version, anchor_block_id: anchor.block_id, visibility_mode: state.visibility, action: "show",
  };
  const output: PresentationCue[] = [];
  const face = state.visibility === "face_to_face" && state.identity_known &&
    blocks.some((block) => block.speaker?.identity_confirmed && block.speaker.speaker_id === "pianpian");
  const expression = proposal.presentation?.find((suggestion) => suggestion.kind === "pianpian_expression" &&
    suggestion.expression !== undefined && expressions.has(suggestion.expression))?.expression;
  if (face && expression !== undefined) {
    output.push(PresentationCueSchema.parse({
      ...base, cue_id: `${anchor.block_id}_stage`, channel: "character_stage",
      asset_id: `char_pianpian_exp_${String(expression).padStart(2, "0")}`,
      timing: "on_block_visible", once_per_campaign: false,
      media_meta: { width: 967, height: 2160, orientation: "portrait" },
    }));
  }
  // The final afterword may close the phase in the same atomic commit. Its facts still have to qualify.
  const depicted = state.ending?.phase === "finished" && context.state.ending?.phase === "afterword"
    ? { ...state, ending: { ...state.ending, phase: "afterword" as const } } : state;
  const eligible = possibleIllustrations(depicted);
  const narration = blocks.filter(b => b.kind === "narration" || b.kind === "ending").map(b => b.text);
  let selected: IllustrationId | undefined;
  let lastEvidence = -1;
  for (const suggestion of proposal.presentation ?? []) {
    const id = suggestion.kind;
    if (id === "pianpian_expression" || !eligible.includes(id) || suggestion.observed !== illustrations[id].observed) continue;
    if (id === "cg07" && context.state.ending?.phase !== "afterword") continue;
    if (id === "cg06" && !face) continue;
    const quotes = suggestion.evidence ? [suggestion.evidence] : id === "cg06" ? narration : [];
    for (const quote of quotes) {
      if (!supportsIllustration(id, quote, narration)) continue;
      const position = narration.join("\n").lastIndexOf(quote);
      if (position >= lastEvidence) { selected = id; lastEvidence = position; }
    }
  }
  // An omitted or paraphrased citation cannot hide a view independently supported by the actual narration.
  if (!selected && eligible.includes("cg02")) {
    const proposedViews = (proposal.presentation ?? []).filter(suggestion =>
      suggestion.kind === "cg02" || suggestion.kind === "cg03");
    const allows = (id: "cg02" | "cg03") => !proposedViews.length ||
      proposedViews.some(suggestion => suggestion.kind === id && suggestion.observed === illustrations[id].observed);
    for (const passage of narration) {
      for (const sentence of passage.split(/[。！？\n]/u).filter(Boolean)) {
        if (allows("cg03") && supportsIllustration("cg03", sentence, [passage])) selected = "cg03";
        else if (allows("cg02") && supportsIllustration("cg02", sentence, [passage])) selected = "cg02";
      }
    }
  }
  if (selected) {
    const { width, height } = illustrations[selected];
    output.push(PresentationCueSchema.parse({
      ...base, cue_id: `${anchor.block_id}_cg`, channel: "cg", asset_id: "cg_" + selected.slice(2),
      timing: "on_turn_end", once_per_campaign: true, media_meta: { width, height, orientation: width > height ? "landscape" : "portrait", label_hidden: true },
    }));
  }
  return output;
}
