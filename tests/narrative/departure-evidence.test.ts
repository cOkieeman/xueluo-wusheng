import { describe, expect, it } from "vitest";
import { NarrativeProposalSchema } from "@xueluo/contracts/internal";
import {
  DepartureEvidenceReferenceError, resolveDepartureEvidenceReferences,
} from "../../packages/engine/src/narrative/departure-evidence.js";

const gateSentence = "走过最后一重砖洞，你们一起走出了城门。";
const boatSentence = "船已驶离了码头，你们在窄舱里并肩坐着。";
const gateEvent = { type: "pianpian_departed", via: "gate", together: true };
const narration = (text: string) => ({ kind: "narration", text });

function wire(blocks: unknown[], event: Record<string, unknown> = {}) {
  return { blocks, events: [{ ...gateEvent, evidence_from_block: 1, ...event }],
    response_point: { type: "free_action" }, sources: [] };
}

describe("model-only departure evidence references", () => {
  it.each([["gate", gateSentence], ["boat", boatSentence]])("copies the selected %s block without rephrasing it", (via, sentence) => {
    const input = wire([narration("天光逐渐暗下来。"), narration(` ${sentence} `)], { via, evidence_from_block: 2 });
    resolveDepartureEvidenceReferences(input);
    const normalized = NarrativeProposalSchema.parse(input);
    expect(normalized.events).toEqual([{ ...gateEvent, via, evidence: sentence }]);
    expect(normalized.blocks).toEqual(input.blocks);
  });

  it.each([
    "守门的兵丁收了路引，摆手放行，你们并肩穿过那段幽暗的砖洞，脚下从石板换成了夯土。再抬头时，城楼已在身后，眼前是望不到头的官道……",
    "守门的兵丁收了路引……挥手放行。你们并肩走出门洞，踏上南去的官道。……回望时，永定门的城楼灰沉沉立在晨光里……",
  ])("copies a full multi-sentence reference without trying to identify a formulaic phrase", passage => {
    const input = wire([narration(passage)]);
    resolveDepartureEvidenceReferences(input);
    const normalized = NarrativeProposalSchema.parse(input);
    expect(normalized.events).toEqual([{ ...gateEvent, evidence: passage }]);
    expect(normalized.blocks).toEqual([narration(passage)]);
  });

  it("bounds the citation field while preserving the complete source block", () => {
    const passage = gateSentence.repeat(100);
    const input = wire([narration(passage)]);
    resolveDepartureEvidenceReferences(input);
    const normalized = NarrativeProposalSchema.parse(input);
    expect(normalized.events).toEqual([{ ...gateEvent, evidence: passage.slice(0, 1000) }]);
    expect(normalized.blocks).toEqual([narration(passage)]);
  });

  it.each([0, -1, 1.5, 2, "1", null])("rejects out-of-scope block number %j", evidence_from_block => {
    const input = wire([narration(gateSentence)], { evidence_from_block });
    expect(() => resolveDepartureEvidenceReferences(input)).toThrow(DepartureEvidenceReferenceError);
  });

  it.each([
    { kind: "dialogue", text: gateSentence },
    { kind: "narration", speaker: "pianpian", text: gateSentence },
    narration(" "),
  ])("requires a nonempty narration reference", block => {
    expect(() => resolveDepartureEvidenceReferences(wire([block]))).toThrow(DepartureEvidenceReferenceError);
  });

  it("rejects mixed citation forms and references on other event types", () => {
    expect(() => resolveDepartureEvidenceReferences(wire([narration(gateSentence)], { evidence: gateSentence })))
      .toThrow(DepartureEvidenceReferenceError);
    expect(() => resolveDepartureEvidenceReferences(wire([narration(gateSentence)], { type: "pianpian_left_estate" })))
      .toThrow(DepartureEvidenceReferenceError);
  });

  it("keeps canonical citation compatibility and preserves unknown fields for strict rejection", () => {
    const input = { ...wire([narration(gateSentence)]), events: [{ ...gateEvent, evidence: gateSentence }] };
    expect(resolveDepartureEvidenceReferences(input)).toBeUndefined();
    expect(NarrativeProposalSchema.parse(input)).toEqual(input);
    const extra = wire([narration(gateSentence)], { fate_resolved: true });
    resolveDepartureEvidenceReferences(extra);
    expect(NarrativeProposalSchema.safeParse(extra).success).toBe(false);
  });
});
