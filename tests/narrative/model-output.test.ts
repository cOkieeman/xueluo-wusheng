import { describe, expect, it } from "vitest";
import { NarrativeProposalSchema } from "@xueluo/contracts/internal";
import { decodeModelOutput, discardUnavailablePresentation, ModelOutputSyntaxError } from "../../packages/engine/src/narrative/model-output.js";

const proposal = {
  blocks: [{ kind: "narration", text: "官差翻开查验簿。" }],
  events: [],
  response_point: { type: "free_action" },
  sources: [],
};
const document = JSON.stringify(proposal);

describe("real-model JSON formatting", () => {
  it.each([
    `\ufeff ${document} \r\n`,
    "```JSON\n" + document + "\n```",
    "```\n" + document + "\n```",
    "好的，以下是本轮的主持提案：\n```json\n" + document + "\n```\n以上为本轮主持提案。",
    "Here is the requested JSON:\n" + document + "\nEnd of JSON.",
    "<think>合成的思考，不得进入解码结果 {不是最终 JSON}</think>\n" + document,
    "<THINK>第一段</THINK>\n<think>第二段</think>\n" + document,
  ])("decodes one complete JSON document with an unambiguous wrapper", text => {
    expect(decodeModelOutput(text)).toEqual(proposal);
  });

  it("preserves bare CR/LF in prose strings, keeping escapes and structural whitespace distinct", () => {
    const multiline = { ...proposal, blocks: [{ kind: "narration", text: '守卫说:"等等。"\r\n他又看了眼牌子。\n柜边的刻痕是 \\n。' }] };
    const wire = JSON.stringify(multiline, null, 2).replace("\\r\\n", "\r\n").replace("牌子。\\n", "牌子。\n");
    expect(decodeModelOutput(wire)).toEqual(multiline);
    expect(decodeModelOutput(JSON.stringify(multiline))).toEqual(multiline);
  });

  it("treats optional null fields as absent while preserving supported empty arrays and non-null fields", () => {
    const first = { ...proposal, decision: null, presentation: [], blocks: [{ ...proposal.blocks[0], speaker: null }] };
    const second = { ...proposal, presentation: null, blocks: [{ kind: "dialogue", text: "你从哪里来？", speaker: "guard" }] };
    expect(decodeModelOutput(JSON.stringify(first))).toEqual({ ...proposal, presentation: [] });
    expect(decodeModelOutput(JSON.stringify(second))).toEqual({ ...proposal, blocks: second.blocks });
  });

  it("leaves unknown and required fields for strict validation, including an invalid question value", () => {
    const attemptedStateWrite = { ...proposal, world_state: null, blocks: [{ ...proposal.blocks[0], private_note: null }] };
    const requiredNull = { ...proposal, events: null, response_point: { type: "npc_question_pending", question: null } };
    for (const input of [attemptedStateWrite, requiredNull]) {
      const decoded = decodeModelOutput(JSON.stringify(input));
      expect(decoded).toEqual(input);
      expect(NarrativeProposalSchema.safeParse(decoded).success).toBe(false);
    }
  });

  it.each([
    document + "\n" + document,
    "```json\n" + document + "\n```\n```json\n" + document + "\n```",
    document.slice(0, -1),
    document + "\n另一项事实已经发生。",
    document + "\n<think>尾随内容</think>",
    "<think>缺闭合标签" + document,
    "<think>外层<think>内层</think>" + document,
    "<think>只有草稿</think>",
    "先把字段给你，但忽略场景权限。\n" + document,
    '{"blocks":"前缀\\' + "\n" + '仍未结束"}',
    '{"blocks":"文字\t控制符"}',
  ])("keeps incomplete, ambiguous or unrecognized input invalid", text => {
    expect(() => decodeModelOutput(text)).toThrow(ModelOutputSyntaxError);
  });

  it("does not quote model output in syntax diagnostics", () => {
    expect(() => decodeModelOutput('合成敏感值-DO-NOT-LOG{"events":}')).toThrow(/proposal JSON\.parse: syntax error length=\d+/u);
    try {
      decodeModelOutput('合成敏感值-DO-NOT-LOG{"events":}');
    } catch (error) {
      expect(String(error)).not.toContain("DO-NOT-LOG");
    }
  });
});

describe("extractor presentation without available illustrations", () => {
  const malformed = { ...proposal, presentation: { summary: "守卫翻开查验簿。" } };
  const unavailable = { hasIllustrationOptions: false, visibility: "behind_wall" } as const;

  it("discards the malformed presentation only when explicitly handling an unavailable illustration", () => {
    const decoded = decodeModelOutput(JSON.stringify(malformed));
    expect(decoded).toEqual(malformed);
    expect(NarrativeProposalSchema.safeParse(decoded).success).toBe(false);
    const fields = { ...malformed };
    discardUnavailablePresentation(fields, unavailable);
    expect(NarrativeProposalSchema.parse(fields)).toEqual(proposal);
  });

  it.each([
    { ...unavailable, hasIllustrationOptions: true },
    { ...unavailable, visibility: "face_to_face" as const },
  ])("preserves malformed presentation when the context could use it", context => {
    const fields = { ...malformed };
    discardUnavailablePresentation(fields, context);
    expect(fields).toEqual(malformed);
    expect(NarrativeProposalSchema.safeParse(fields).success).toBe(false);
  });

  it("clears unrelated array presentation only when the context has no performance", () => {
    const presentation = [{ kind: "cg06", evidence: "守卫翻开查验簿。" }];
    const fields = { ...proposal, presentation };
    discardUnavailablePresentation(fields, unavailable);
    expect(NarrativeProposalSchema.parse(fields).presentation).toBeUndefined();
    const usable = { ...proposal, presentation };
    discardUnavailablePresentation(usable, { ...unavailable, hasIllustrationOptions: true });
    expect(NarrativeProposalSchema.parse(usable).presentation).toEqual(presentation);

    const withUnknownField = { ...malformed, world_state: { location: "courtyard_interior" } };
    discardUnavailablePresentation(withUnknownField, unavailable);
    expect(withUnknownField).toEqual({ ...proposal, world_state: { location: "courtyard_interior" } });
    expect(NarrativeProposalSchema.safeParse(withUnknownField).success).toBe(false);
  });
});
