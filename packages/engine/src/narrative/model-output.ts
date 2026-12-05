import type { Visibility } from "@xueluo/contracts";

const chinesePreface = /^(?:(?:好(?:的)?|当然)[，,。！!]\s*)?(?:(?:以下|下面)(?:是|为)?|这是)?\s*(?:本轮的?\s*)?(?:JSON(?:\s*格式(?:的)?)?(?:\s*(?:主持)?提案)?|(?:主持)?提案(?:\s*JSON)?)\s*[：:]\s*/iu;
const englishPreface = /^(?:here(?: is|[’']s) (?:the )?(?:requested )?)?JSON(?: (?:proposal|response))?\s*:\s*/iu;
const closingNote = /(?<=[}`])\s+(?:以上(?:是|为)?(?:本轮的?)?(?:\s*JSON\s*)?(?:主持)?(?:提案|回复)?[。.!！]?|End of JSON[.!]?)$/iu;
const wholeFence = /^```(?:json\b)?([\s\S]*)```$/iu;

const openingThink = /^<think\s*>/iu;
const nextThinkTag = /<\/?think\s*>/iu;

export class ModelOutputSyntaxError extends Error {
  constructor(body: string, error: unknown) {
    // Native parse errors may quote arbitrary output, including private material.
    const message = error instanceof SyntaxError ? error.message : "";
    const category = !body ? "empty document" : /^Unexpected end of JSON input$|^Unterminated string in JSON/u.test(message)
      ? "unexpected end" : /^Unexpected non-whitespace character after JSON/u.test(message) ? "trailing content" : "syntax error";
    const offset = / at position (\d{1,7})(?: \(line \d+ column \d+\))?$/.exec(message)?.[1];
    super("proposal JSON.parse: " + category + " length=" + body.length + (offset ? " offset=" + offset : ""));
    this.name = "ModelOutputSyntaxError";
  }
}

function unwrapLeadingThinking(body: string): string {
  for (let opening = openingThink.exec(body); opening; opening = openingThink.exec(body)) {
    const content = body.slice(opening[0].length);
    const next = nextThinkTag.exec(content);
    // An incomplete or nested wrapper is ambiguous. Let the normal parser reject it.
    if (!next || !next[0].startsWith("</")) return body;
    body = content.slice(next.index + next[0].length).trimStart();
  }
  return body;
}

function escapeRawLineBreaks(body: string): string {
  let inString = false;
  let escaped = false;
  let copiedThrough = 0;
  const parts: string[] = [];
  for (let i = 0; i < body.length; i++) {
    const char = body[i];
    if (escaped) {
      escaped = false;
    } else if (char === '"') {
      inString = !inString;
    } else if (inString && char === "\\") {
      escaped = true;
    } else if (inString && (char === "\n" || char === "\r")) {
      parts.push(body.slice(copiedThrough, i), char === "\n" ? "\\n" : "\\r");
      copiedThrough = i + 1;
    }
  }
  if (!parts.length) return body;
  parts.push(body.slice(copiedThrough));
  return parts.join("");
}

function record(input: unknown): input is Record<string, unknown> {
  return input !== null && typeof input === "object" && !Array.isArray(input);
}

export function discardUnavailablePresentation(
  fields: Record<string, unknown>,
  context: { hasIllustrationOptions: boolean; visibility: Visibility },
): void {
  if (!context.hasIllustrationOptions && context.visibility !== "face_to_face") {
    delete fields.presentation;
  }
}

export function decodeModelOutput(text: string, allowProposalNulls = true): unknown {
  // Remove only recognized wrapper text around the whole JSON document. Never select
  // one candidate from several objects, discard extra JSON keys, or infer missing content.
  const wrapped = unwrapLeadingThinking(text.trim()).replace(chinesePreface, "").replace(englishPreface, "")
    .replace(closingNote, "").trim();
  const body = (wholeFence.exec(wrapped)?.[1] ?? wrapped).trim();
  let result: unknown;
  try {
    result = JSON.parse(escapeRawLineBreaks(body));
  } catch (error) {
    throw new ModelOutputSyntaxError(body, error);
  }
  if (record(result)) {
    if (allowProposalNulls && result.decision === null) delete result.decision;
    if (allowProposalNulls && result.presentation === null) delete result.presentation;
    if (Array.isArray(result.blocks)) {
      for (const block of result.blocks) if (record(block) && block.speaker === null) delete block.speaker;
    }
  }
  return result;
}
