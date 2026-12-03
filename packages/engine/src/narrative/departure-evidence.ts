// The reference is resolved on the model wire. The event has the same shape as a direct citation.
export class DepartureEvidenceReferenceError extends Error {}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function resolveDepartureEvidenceReferences(input: unknown): void {
  if (!record(input) || !Array.isArray(input.events)) return;
  const blocks: unknown[] = Array.isArray(input.blocks) ? input.blocks : [];
  for (const event of input.events as unknown[]) {
    if (!record(event) || !Object.hasOwn(event, "evidence_from_block")) continue;
    if (event.type !== "pianpian_departed" || Object.hasOwn(event, "evidence")) {
      throw new DepartureEvidenceReferenceError("Departure evidence reference requires one exclusive pianpian_departed citation");
    }
    const position = event.evidence_from_block;
    if (typeof position !== "number" || !Number.isInteger(position) || position < 1 || position > blocks.length) {
      throw new DepartureEvidenceReferenceError("Departure evidence reference is not a valid one-based block number");
    }
    const block = blocks[position - 1];
    if (!record(block) || block.kind !== "narration" || typeof block.text !== "string" || Object.hasOwn(block, "speaker")) {
      throw new DepartureEvidenceReferenceError("Departure evidence reference must name a narration block");
    }
    const evidence = block.text.trim().slice(0, 1000);
    if (!evidence) throw new DepartureEvidenceReferenceError("Departure evidence reference names an empty narration block");
    event.evidence = evidence;
    delete event.evidence_from_block;
  }
}

