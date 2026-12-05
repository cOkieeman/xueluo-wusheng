import {
  NarrativeProposalSchema, StoryContextSchema, WorldEventSchema,
  type NarrativeProposal, type Narrator, type StoryContext,
} from "@xueluo/contracts/internal";
import { ResponsePointSchema } from "@xueluo/contracts";
import { ZodError, type ZodIssue } from "zod";
import { ModelError, type ModelService, type ModelSettings } from "../providers/index.js";
import { charactersPath, manualPath, type StoryIndex } from "../retrieval/index.js";
import { illustrationsForRequest, sceneChapters } from "../retrieval/scene-chapters.js";
import { loadStandingGuidance, loadStoryGuidance } from "../retrieval/story-guidance.js";
import { illustrations } from "../domain/scene-illustrations.js";
import { calendarNarrativeContext } from "../domain/calendar.js";
import { fastForwardBudget, maxPlayerActionMinutes } from "../domain/fast-forward.js";
import { fastForwardQuestion, narratedMinutes, rememberWait } from "../domain/fast-forward-boundary.js";
import { endingFor } from "../domain/ending.js";
import { InvalidProposal, pianpianName } from "../domain/narrative.js";
import { sourceFingerprint, summarizeZodIssues } from "./diagnostics.js";
import { buildTurnPreset } from "./turn-preset.js";
import { decodeModelOutput, discardUnavailablePresentation, ModelOutputSyntaxError } from "./model-output.js";
import { DepartureEvidenceReferenceError, resolveDepartureEvidenceReferences } from "./departure-evidence.js";
import { buildExtractorInstructions, departureEvidenceInstructions } from "./prompt-instructions.js";
import { buildWriterPrompt, parseWriterDraft, trimWriterSignoff, storyHistoryCharacters, WriterOutputError } from "./writer.js";
import { missingGateRiskDecision, missingTeachingDecision } from "./extraction-check.js";
import { buildEventChoices, EventChoiceError, resolveEventChoices, type EventChoice } from "./event-choices.js";

export interface NarrativeTrace {
  generation_attempt_id: string;
  state_version: number;
  session_revision: number;
  sources: { ref: string; characters: number; truncated: boolean }[];
  history_omitted: number;
}

const sourceErrorCodes = new Set(["STORY_SECTION_NOT_FOUND", "STORY_SOURCE_UNAVAILABLE", "INVALID_STORY_SOURCE",
  "INVALID_STORY_ENTRY", "INVALID_STORY_QUERY", "STORY_BYTES_UNAVAILABLE"]);
const maxNarrativePromptCharacters = 96_000;

type Excerpt = { ref: string; text: string; truncated: boolean };

export async function buildStoryContext(index: StoryIndex, input: StoryContext) {
  const ctx = StoryContextSchema.parse(input);
  const standing: Excerpt[] = [];
  const excerpts: Excerpt[] = [];
  const turnExcerpts: Excerpt[] = [];
  const loadedRefs = new Set<string>();
  function addChapter(target: Excerpt[]) {
    return async (path: typeof manualPath | typeof charactersPath, titleOrAnchor: string, max = Infinity) => {
      const source = await index.section(path, titleOrAnchor);
      const ref = path + "#" + source.title;
      if (loadedRefs.has(ref)) return;
      loadedRefs.add(ref);
      target.push({ ref, text: source.text.slice(0, max), truncated: source.text.length > max });
    };
  }
  const chapter = addChapter(excerpts);
  const turnChapter = addChapter(turnExcerpts);
  const ooc = ctx.command.command_type === "ooc_question";
  const playerText = "text" in ctx.command.payload ? ctx.command.payload.text : "";
  if (ooc) {
    // Read only player-facing references needed to answer this question.
    if (/判定|掷骰|骰点|难度|加值/u.test(playerText)) await chapter(manualPath, "2.2 一颗骰子，两种结果", 950);
    if (/选本事|专长|车卡/u.test(playerText)) await chapter(manualPath, "0.3 车卡", 1200);
    if (/开团前|来京|来北京|北上|来路|同行|这四年|早年经历/u.test(playerText)) {
      // The opening of 4.1 is the player character's established identity and travel background.
      await chapter(manualPath, "4.1 方知宥", 250);
    }
  } else {
    await loadStandingGuidance(addChapter(standing));
    await loadStoryGuidance(ctx, playerText, chapter, turnChapter);
    for (const title of sceneChapters(ctx, playerText)) await chapter(manualPath, title, 3200);
  }
  const cgOptions = [...illustrationsForRequest(ctx, playerText)].map(kind => ({ kind, observed: illustrations[kind].observed }));
  if (cgOptions.length) {
    const source = await index.section(manualPath, "cg");
    const rows = source.text.split(/\r?\n/);
    for (const { kind } of cgOptions) {
      const row = rows.find(line => line.includes("`CG/" + kind.slice(2) + ".png`"));
      if (!row) throw new Error("INVALID_STORY_SOURCE");
      excerpts.push({ ref: manualPath + "#" + kind, text: row, truncated: false });
    }
  }
  if ((ooc ? /原作|条目/u : /原作|条目|台词/u).test(playerText)) {
    if (!ooc) await turnChapter(manualPath, "按需查阅原作", 900);
    const number = /(?:条目[号 #【\[]*|原作[ #【\[]*)(\d{1,6})(?!\d)/.exec(playerText);
    let id = number ? Number(number[1]) : undefined;
    if (!id) {
      const phrase = /[「“《"‘]([^」”》"’]{2,64})[」”》"’]/.exec(playerText)?.[1]
        ?? /团扇|香囊|泠音阁|苏怜烟|雁儿姐|老林头|林翩翩|方知宥/.exec(playerText)?.[0];
      if (phrase) id = (await index.searchOriginal(phrase, 1))[0]?.id;
    }
    if (id && id <= 117621) for (const entry of await index.originalEntry(id)) {
      (ooc ? excerpts : turnExcerpts).push({ ref: "02#" + entry.id, text: entry.text.slice(0, 650), truncated: entry.text.length > 650 });
    }
  }
  // Keep canonical facts in the engine. Older lines can be read back from SQLite on subsequent turns.
  let remaining = ooc ? 4500 : storyHistoryCharacters;
  const history: { kind: string; text: string; speaker?: string }[] = [];
  for (let i = ctx.history.length - 1; i >= 0 && remaining > 0; i--) {
    const item = ctx.history[i]!;
    const text = item.text.slice(-remaining);
    history.unshift({ kind: item.kind, text, speaker: item.speaker?.display_name });
    remaining -= text.length;
  }
  const trace: NarrativeTrace = {
    generation_attempt_id: ctx.generation_attempt_id, state_version: ctx.state_version,
    session_revision: ctx.session_revision,
    sources: [...standing, ...excerpts, ...turnExcerpts].map(s => ({ ref: s.ref, characters: s.text.length, truncated: s.truncated })),
    history_omitted: ctx.history.length - history.length,
  };
  const state = ctx.state;
  const ending = endingFor(state);
  const preset = buildTurnPreset(ctx);
  const calendar = calendarNarrativeContext(state);
  const openingGate = state.location === "yongding_gate" && ctx.command.command_type === "player_action" &&
    calendar.clock.date.month === 2 && calendar.clock.date.day === 10 && !calendar.first_entry &&
    Object.keys(calendar.established).length === 0 && !state.ending;
  const localCalendar = openingGate ? {
    clock: calendar.clock,
    scene_locations: Object.fromEntries([state.location, ...preset.scene_moves.map(event => event.location)]
      .map(location => [location, calendar.scene_locations[location]])),
  } : { ...calendar, inquiry: calendar.inquiry?.basis.kind ?? null };
  const extractContext = {
    location: state.location, visibility: state.visibility,
    identity_known: state.identity_known, gate_queue: state.gate_queue, gate_tutorial_used: state.gate_tutorial_used,
    player_specialty: state.player_specialty, relationship: state.relationships,
    facts: state.facts.slice(-12),
    ...(!openingGate ? { ending: { left_estate: ending.left_estate, departed_via: ending.departed_via,
      health: ending.health, outcome: ending.outcome, phase: ending.phase,
      ...(ending.phase === "reconciliation" ? { reconciliation: ending.reconciliation, safe_reunion: ending.safe_reunion } : {}) } } : {}),
    illustration_options: cgOptions,
    source_refs: trace.sources.map(source => source.ref),
    scene: state.scene, response_point: state.response_point,
    ...(ctx.command.command_type === "fast_forward" ? { fast_forward_limit_minutes: fastForwardBudget(state, ctx.command.payload.minutes) } : {}),
    ...(ctx.command.command_type === "player_action" ? {
      action_time_limit_minutes: maxPlayerActionMinutes,
      ...(/睡|安歇|过夜/u.test(ctx.command.payload.text) ? {
        minutes_until_next_dawn: 1440 - calendar.clock.minute_of_day + 360,
      } : {}),
    } : {}),
    decision: ctx.decision, calendar: localCalendar, turn_preset: preset,
    command: { type: ctx.command.command_type, payload: ctx.command.payload },
  };
  const writer = buildWriterPrompt(ctx, { history, standing, excerpts, turnExcerpts });
  if (writer.system.length + writer.user.length > maxNarrativePromptCharacters) {
    throw new ModelError("GENERATION_FAILED", "narrative request exceeds context size limit");
  }
  return { writer, extractor: { system: buildExtractorInstructions(ctx, preset, cgOptions.length > 0), context: extractContext }, trace };
}

// Reject malformed envelopes and narrative attempts to write engine-owned state. Runtime checks again before commit.
class ProposalRejection extends ModelError {
  constructor(detail: string, readonly correction: string) { super("INVALID_PROPOSAL", detail); }
}

class WriterReviewRejection extends ProposalRejection {}

const writerReviewCorrections = {
  player_agency: "不要替知宥作答或作出新的决定。玩家已授权如实回答、例行登记或回房睡下的部分可以简述，不能替他另作承诺、撒谎或决定。",
  unauthorized_transition: "正文让知宥未经授权换了地点，或跨过了本局尚未成立的关键条件。请停在当前实际进展或下一次交给玩家的选择处。",
  unresolved_risk: "这个行动有实际风险，而成败仍未判定。写到玩家尝试之后、结果未揭晓时为止，留给填表员提出普通判定。",
} as const;

function formatCorrection(issues: readonly ZodIssue[], details: string): string {
  const hints = new Set<string>(["按协议修正字段，保留原先已成立的事实。校验路径与类型为 " + details + "。"]);
  for (const issue of issues) {
    if (issue.code === "unrecognized_keys") hints.add("删除协议外字段；正文、事件和回应点按 JSON 示例的字段写。");
    if (issue.path[0] === "sources") hints.add("sources 只接受逐字复制本轮章节 ref 的字符串数组。不要复制资料对象；无正式引用可以直接省略 sources。");
    if (issue.path[0] === "events" && issue.code === "invalid_union_discriminator") {
      hints.add('npc_question_pending、free_action、continue_allowed 只能放在顶层 response_point。删掉 events 中误放的回应点。events 只记录本轮实际发生的变化，可用 {"choice":1} 引用已提供的对应 event_choices，或用协议事件（如实际移动的 scene_moved）。没有变化就填 events: []。');
    }
    switch (issue.path.at(-1)) {
      case "location":
      case "method":
        hints.add("实际到达才写 scene_moved。直接复制 turn_preset.scene_moves 里这次实际发生的对象，location 和 method 都是英文枚举。");
        break;
      case "mode":
        hints.add("若与翩翩的感知方式确实发生变化，按 turn_preset.scene_contacts 的写法选一个 mode；其他人物交谈只写 blocks。");
        break;
      case "presentation":
        hints.add("presentation 必须是数组；没有符合条件的演出就省略它。");
        break;
      case "decision":
        hints.add("确需新判定才写 decision 对象，并令 events 为空；否则省略它，不写 null。");
        break;
      case "fact":
      case "npc":
      case "source":
        hints.add('修正事实对象。只用 {"type":"player_observed","fact":"已见闻的事实"} 或 {"type":"npc_learned","npc":"guard","fact":"先前听见的答复","source":"heard_from_player"}。翩翩本人用 npc:"pianpian"。');
        break;
      case "minutes":
        hints.add('时钟对象只可写 {"type":"story_time_advanced","minutes":60}，按实际已过去的分钟填整数，不附其他键。');
        break;
      case "speaker":
        hints.add("speaker 只可填 pianpian、guard 或真正未辨的 unknown。看院人、车夫等在前一条旁白点明，后续 dialogue 省略 speaker 字段。");
        break;
      case "response_point":
      case "question":
        hints.add(questionCorrection);
        break;
    }
  }
  return [...hints].join("\n");
}

export function validateProposal(input: unknown, ctx: StoryContext): NarrativeProposal {
  const parsed = NarrativeProposalSchema.safeParse(input);
  if (!parsed.success) {
    const { issues } = parsed.error;
    const details = summarizeZodIssues(issues);
    const label = issues.some(issue => issue.code === "unrecognized_keys") ? "proposal unexpected fields: " : "proposal schema: ";
    throw new ProposalRejection(label + details, formatCorrection(issues, details));
  }
  const p = parsed.data;
  const reject = (reason: string, correction: string): never => { throw new ProposalRejection(reason, correction); };
  if (p.response_point.type === "npc_question_pending" && !p.response_point.question.trim()) {
    reject("proposal response_point.question is blank", questionCorrection);
  }
  if (!ResponsePointSchema.safeParse(p.response_point).success) {
    reject("proposal response_point.question is not plain text", "回应点使用非空纯文本，删除标签或空字符。");
  }
  for (const [i, block] of p.blocks.entries()) {
    if (/<\/?[a-z][^>]*>|\u0000/i.test(block.text)) reject("proposal blocks[" + i + "].text contains markup or NUL", "正文只能使用纯文本，请删除标签和空字符。");
    if (block.speaker === "player") reject("proposal blocks[" + i + "].speaker speaks for player", "只写 NPC 的发言，删除代玩家说的话。");
    if (block.kind === "player_action") reject("proposal blocks[" + i + "].kind is engine-owned player input", "玩家输入由引擎显示，请删除 player_action 块。");
  }
  for (const [i, event] of p.events.entries()) {
    if (["intro_entered", "specialty_selected", "tutorial_used", "response_point_set"].includes(event.type)) {
      reject("proposal events[" + i + "].type is engine-owned: " + event.type, "从 events 中删除引擎专属事件 " + event.type + "，回应点通过 response_point 表达。");
    }
    if (event.type === "npc_learned" && event.publicly_known) {
      reject("proposal npc_learned.publicly_known is engine-owned", "从 npc_learned 删除公开来源标记，引擎会核对已公开的原话。");
    }
  }
  if (ctx.command.command_type === "ooc_question") {
    const hint = "这轮是场外问答，blocks 只放 ooc_answer，events 为空，并省略 decision 和 presentation。";
    if (p.events.length) reject("proposal out-of-character answer includes events",hint);
    if (p.presentation?.length) reject("proposal out-of-character answer includes presentation",hint);
    if (p.decision) reject("proposal out-of-character answer proposes a decision",hint);
    if (p.blocks.some(b => b.kind !== "ooc_answer")) reject("proposal out-of-character answer has non-OOC blocks",hint);
  }
  if (p.decision && ctx.decision?.raw_roll != null) reject("proposal decision attempts to reopen locked roll", "骰值已经锁定，请删去 decision，按原成败后果写正文。");
  if (p.decision?.kind === "gate_eavesdropping") {
    if (!ctx.state.gate_queue) reject("proposal gate tutorial outside gate queue", "已经离开城门队伍，请删去偷听教学判定。");
    if (ctx.state.gate_tutorial_used) reject("proposal gate tutorial already used", "本局已使用偷听教学，请删去重复教学。");
    if (p.decision.difficulty_dc !== 10) reject("proposal gate tutorial difficulty differs from fixed DC", "偷听教学的 difficulty_dc 固定为 10。");
    if (p.decision.specialty_key !== "cunning") reject("proposal gate tutorial specialty differs from fixed specialty", "偷听教学的 specialty_key 固定为 cunning。");
  }
  if (p.events.length === 0 && !ctx.state.identity_known && ctx.state.visibility === "unknown_voice") {
    if (p.blocks.some(b => pianpianName.test(b.text))) reject("proposal block reveals unknown speaker identity", "此时只听见未知声源，正文按可听见的内容描写，省去对方姓名与身份。");
    if (p.response_point.type === "npc_question_pending" && pianpianName.test(p.response_point.question)) {
      reject("proposal response_point.question reveals unknown speaker identity", "回应点的问句泄露了未辨认的身份。改用玩家实际能听见的内容，省去姓名。");
    }
  }
  return p;
}

// Aliases can only name a single excerpt actually loaded for this turn.
async function canonicalSource(value: string, sources: NarrativeTrace["sources"], index: number): Promise<string> {
  const name = value.trim();
  if (sources.some(source => source.ref === name)) return name;
  const matches = sources.filter(({ ref }) => {
    const [path, title] = ref.split("#");
    if (!path || !title) return false;
    const book = path.slice(0, 2);
    const aliases = [title, book + "§" + title, book + "#" + title];
    const section = /^(\d+\.\d+[a-z]?)\s/.exec(title)?.[1];
    if (section) aliases.push(section, book + "§" + section);
    const reflection = /^(?:[四五六七八] (R[1-6])|(R4\.[1-4]))[\s\u3000]/.exec(title);
    const refTag = reflection?.[1] ?? reflection?.[2];
    if (refTag) aliases.push(refTag, book + "§" + refTag);
    if (title.startsWith("七 R4 与 R5 合并")) aliases.push("R5", book + "§R5");
    if (book === "02") aliases.push("[" + title + "]", "条目" + title);
    if (/^第[二三]段 /.test(title) && path === manualPath) aliases.push("00§5.1", "00§5.1 " + title.split(" ")[0]);
    if (/^cg\d\d$/i.test(title)) aliases.push(title.toUpperCase(), book + "§" + title.toUpperCase());
    return aliases.includes(name);
  });
  if (matches.length !== 1) {
    const issue = matches.length ? "ambiguous" : "unknown or unloaded";
    throw new ProposalRejection("proposal sources[" + index + "] " + issue +
      " matches=" + matches.length + " loaded=" + sources.length + " " + await sourceFingerprint(name),
      "sources[" + index + "] " + (matches.length ? "同时匹配多个章节" : "没有匹配本轮提供的资料") +
      "。从本轮 sources 里逐字选取实际用到的完整 ref；未引用资料可省略。");
  }
  return matches[0]!.ref;
}

function dialogueReference(blocks: NarrativeProposal["blocks"], fastForward: boolean): string | undefined {
  if (fastForward) return fastForwardQuestion(blocks);
  for (let i = blocks.length - 1; i >= 0; i--) {
    const block = blocks[i]!;
    if (block.kind === "dialogue") return block.text.trim().slice(0, 4096);
  }
}

function knownResponseCopy(input: unknown) {
  const checked = NarrativeProposalSchema.shape.response_point.safeParse(input);
  if (checked.success) return checked.data;
  if (input !== null && typeof input === "object" && !Array.isArray(input) && Object.keys(input).length === 2 &&
      "type" in input && input.type === "npc_question_pending" &&
      "question_from" in input && input.question_from === "last_dialogue") {
    return { type: "npc_question_pending", question_from: "last_dialogue" } as const;
  }
}

function discardRedundantResponseEvents(fields: Record<string, unknown>, question: string | undefined) {
  if (!Array.isArray(fields.events) || !fields.events.length) return;
  const point = knownResponseCopy(fields.response_point);
  if (!point) return;
  fields.events = fields.events.filter((event: unknown) => {
    if (event === null || typeof event !== "object" || !("type" in event) || event.type !== point.type) return true;
    const copy = knownResponseCopy(event);
    if (!copy || copy.type !== point.type) return true;
    if (copy.type !== "npc_question_pending" || point.type !== "npc_question_pending") return false;
    if ("question" in copy && "question" in point) return copy.question !== point.question;
    if ("question_from" in copy && "question_from" in point) return false;
    return question !== ("question" in copy ? copy.question : "question" in point ? point.question : undefined);
  });
}

function canClearWaitReference(fields: Record<string, unknown>, blocks: NarrativeProposal["blocks"], index?: number): boolean {
  const last = blocks.at(-1);
  const cited = index === undefined ? blocks.filter(block => block.kind === "dialogue").at(-1) : blocks[index - 1];
  if (last?.kind !== "narration" || /[?？]/u.test(cited?.text ?? "") ||
      blocks.some(block => (block.kind === "narration" || block.speaker) && /[?？]/u.test(block.text))) return false;
  const narrated = narratedMinutes(last.text);
  return Array.isArray(fields.events) && fields.events.some(event =>
    (event?.type === "story_time_advanced" || event?.type === "time_elapsed") && narrated.includes(event.minutes));
}

function groundInterruptedWait(proposal: NarrativeProposal, limit: number): NarrativeProposal {
  if (proposal.response_point.type !== "npc_question_pending") return proposal;
  const { blocks, events } = proposal;
  const isElapsed = (event: NarrativeProposal["events"][number]) =>
    event.type === "story_time_advanced" || event.type === "time_elapsed";
  const reported = events.filter(isElapsed).reduce((total, event) => total + event.minutes, 0);
  if (!reported || reported > limit) return proposal;
  const firstInterruption = events.findIndex(event => event.type === "player_observed" ||
    (event.type === "scene_contact" && event.mode !== "offstage"));
  if (firstInterruption >= 0 && events.slice(firstInterruption + 1).some(isElapsed)) return proposal;

  // The wait limit is not evidence of time passing. A direct interruption can happen immediately.
  const stated = new Set(blocks.slice(0, -1).filter(block => block.kind === "narration").flatMap(block => narratedMinutes(block.text)));
  if (stated.has(reported)) return proposal;
  const elapsed = Math.min(reported, stated.size === 1 ? [...stated][0]! : 0);
  if (elapsed === reported) return proposal;
  const firstElapsed = events.findIndex(isElapsed);
  return { ...proposal, events: events.flatMap<NarrativeProposal["events"][number]>((event, index) => !isElapsed(event) ? [event] :
    index === firstElapsed && elapsed > 0 ? [{ type: "story_time_advanced", minutes: elapsed }] : []) };
}

async function extractProposal(text: string, blocks: NarrativeProposal["blocks"], ctx: StoryContext, trace: NarrativeTrace,
  choices: readonly EventChoice[], hasIllustrationOptions: boolean, dialogue: string | undefined, waitedMinutes?: number) {
  let input: unknown;
  try { input = decodeModelOutput(text); }
  catch (error) {
    if (!(error instanceof ModelOutputSyntaxError)) throw error;
    throw new ProposalRejection(error.message,
      "上一份回复无法解析为完整 JSON。请检查括号、引号和结尾，只输出一个 JSON 对象。");
  }
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw new ProposalRejection("proposal extraction is not an object", "只返回包含 events 和 response_point 的 JSON 对象。");
  }
  if (Object.keys(input).length === 1 && "writer_issue" in input && typeof input.writer_issue === "string" &&
      Object.hasOwn(writerReviewCorrections, input.writer_issue)) {
    const issue = input.writer_issue as keyof typeof writerReviewCorrections;
    throw new WriterReviewRejection("extractor flagged writer issue: " + issue, writerReviewCorrections[issue]);
  }
  if (Object.hasOwn(input, "blocks")) {
    throw new ProposalRejection("proposal extraction attempts to replace blocks", "正文 blocks 已固定。从回复删除 blocks，只提取事件、回应点及可选字段。");
  }
  const fields = { ...input, blocks } as Record<string, unknown>;
  // A copy of the actual response carries no world event. Other invalid entries stay visible to Zod.
  discardRedundantResponseEvents(fields, dialogue);
  try {
    resolveEventChoices(fields, choices);
    resolveDepartureEvidenceReferences(fields);
  }
  catch (error) {
    if (error instanceof EventChoiceError) {
      throw new ProposalRejection(error.message,
        '只按本轮实际发生的事实引用 event_choices 中的现有编号，例如 {"choice":1}。这类对象只含 choice，没重要变化用 events: []。');
    }
    if (!(error instanceof DepartureEvidenceReferenceError)) throw error;
    throw new ProposalRejection(error.message, departureEvidenceInstructions);
  }
  const proposesFaceToFace = Array.isArray(fields.events) && fields.events.some(event =>
    event?.type === "scene_contact" && event.mode === "face_to_face");
  discardUnavailablePresentation(fields, {
    hasIllustrationOptions, visibility: proposesFaceToFace ? "face_to_face" : ctx.state.visibility,
  });
  {
    const point = fields.response_point;
    if (point && typeof point === "object" && "question_from_block" in point) {
      const index = point.question_from_block;
      if (ctx.command.command_type !== "fast_forward" || !("type" in point) || point.type !== "npc_question_pending" ||
          Object.keys(point).some(key => !["type", "question_from_block", "asker_display_name"].includes(key)) ||
          typeof index !== "number" || !Number.isInteger(index) || index < 1 || index > blocks.length) {
        throw new ProposalRejection("proposal invalid fast-forward question block reference", forwardQuestionCorrection);
      }
      const question = fastForwardQuestion(blocks, index);
      if (!question) {
        if (canClearWaitReference(fields, blocks, index)) fields.response_point = { type: "free_action" };
        else throw new ProposalRejection("proposal fast-forward reference is not an NPC question", forwardQuestionCorrection);
      } else {
        if (index !== blocks.length) throw new InvalidProposal("Fast forward continued past a player choice");
        fields.response_point = { type: "npc_question_pending", question,
          ...("asker_display_name" in point ? { asker_display_name: point.asker_display_name } : {}) };
      }
    } else if (point && typeof point === "object" && Object.hasOwn(point, "question_from")) {
      const reference = point as Record<string, unknown>;
      const fastForward = ctx.command.command_type === "fast_forward";
      if (reference.type !== "npc_question_pending" || typeof reference.question_from !== "string" ||
          Object.keys(reference).some(key => !["type", "question_from", "asker_display_name"].includes(key)) ||
          (fastForward && reference.question_from !== "last_dialogue")) {
        throw new ProposalRejection("proposal question_from has an invalid reference shape",
          '使用 question_from 时，response_point 填 {"type":"npc_question_pending","question_from":"last_dialogue"}，可另填已公开的 asker_display_name。');
      }
      if (!dialogue && fastForward && !canClearWaitReference(fields, blocks)) {
        throw new ProposalRejection("proposal question_from does not reference final dialogue",
          forwardQuestionCorrection);
      }
      fields.response_point = dialogue ? { type: "npc_question_pending", question: dialogue,
        ...(Object.hasOwn(reference, "asker_display_name") ? { asker_display_name: reference.asker_display_name } : {}) } : { type: "free_action" };
    }
    if (!Object.hasOwn(fields, "sources")) fields.sources = [];
    if (Array.isArray(fields.sources) && fields.sources.every(ref => typeof ref === "string")) {
      const canonical: string[] = [];
      for (const [i, ref] of fields.sources.entries()) canonical.push(await canonicalSource(ref, trace.sources, i));
      fields.sources = canonical;
    }
  }
  const proposal = validateProposal(fields, ctx);
  if (proposal.events.some(event => event.type === "pianpian_left_estate" && event.together === undefined)) {
    throw new ProposalRejection("proposal pianpian_left_estate is missing together",
      'pianpian_left_estate 需要布尔值 together。实际与知宥同行时填 true，实际独行时填 false。尚未离府就省略事件。');
  }
  if (proposal.events.some(event => event.type === "sachet_transfer" && event.via === undefined)) {
    throw new ProposalRejection("proposal sachet_transfer is missing via",
      'sachet_transfer 的 via 按实际传递路线填 in_person 或 wall_crack。尚未实际交接就省略事件。');
  }
  if (ctx.command.command_type !== "fast_forward") return proposal;
  if (waitedMinutes === undefined) return groundInterruptedWait(proposal, fastForwardBudget(ctx.state, ctx.command.payload.minutes));
  rememberWait(proposal, waitedMinutes);
  return proposal;
}

export type FixedScript = (ctx: StoryContext) => NarrativeProposal | Promise<NarrativeProposal>;
export function createFixedNarrator(script: FixedScript): Narrator {
  return {
    async propose(ctx, signal, validate, onStage) {
      if (signal?.aborted) throw new ModelError("GENERATION_FAILED", "narrator request cancelled");
      const proposal = validateProposal(await script(StoryContextSchema.parse(ctx)), ctx);
      validate?.(proposal);
      return proposal;
    },
  };
}

const contactCorrection = "scene_contact 只记录知宥与林翩翩实际相见、隔墙听见或离场。与守卫或路人交谈时删除 scene_contact，在 blocks 中保留 NPC 当场说出的原话。";
const questionCorrection = "NPC 确实等知宥答复时，用非空 question 概括现场的问题。可用 question_from 引用末条对白。没有待答问题时用 free_action 或 continue_allowed。";
const forwardQuestionCorrection = 'fast_forward 只在 NPC 确实向知宥提问时停下。用 {"type":"npc_question_pending","question_from_block":最后一块对白的编号}（从 1 开始）引用该问句。旁人互问或自语用 free_action，报告实际等待时间。不能补计停点之后的时间或动作。';
const fallbackCorrection = "请核对本轮玩家输入、场景、可见人物与已锁事实，只保留这些事实支持的正文、事件和回应点。";
const reconciliationRejection = "Unestablished story outcome (reconciliation_spoken): ";
const reconciliationSpeakerCorrection = '和解的话须由当场开口的林翩翩说。原稿若由她开口，保留实际话语并标注为 {"kind":"dialogue","speaker":"pianpian","text":"她实际说的话"}。如她尚未开口，保留原场景。';

// Feedback sent back to a provider is authored here. Never echo rejected model output or an exception's text.
const domainCorrections: [string[], string][] = [
  [["Scene change lacks an authorized action and result", "Leaving queue not authorized"],
    "请核对本轮命令、已定判定和当前地点。删去命令种类或判定结果不允许的移动。"],
  [["Absent character speech", "Absent character reflection"], "林翩翩此时不在场。删去由她说出的对白、场内得知的消息或现场反思；其他 NPC 的发言用其实际身份。"],
  [["Narrator spoke for the player", "Waiting did not authorize a decision on the player's behalf"], "移除替玩家发言、选择或答应的内容；只写当场可观察的变化，并停下来等玩家回应。"],
  [["Face is out of sight"], "当前隔墙或只闻其声，请删除对脸、眼神和嘴角动作的描写，只写知宥能听见的声响和对白。"],
  [["Private narrative material", "Private reflection in player prose"], "从正文和问句移除主持私记、后台状态、未公开身份和角色未获悉的事实，保留当场可感知的信息。"],
  [["Historical correction changed the speaker", "The historical correction was not applied"], "按 fact_edit 使用完整 replacement，保留原先的块类型与说话人身份，并沿用已锁判定。"],
  [["The blocked courtyard crack cannot pass the sachet"], "墙缝已经封住，从这处缝无法递物。删除这次隔缝交接，只写实际可发生的声音或等候。"],
  [["Shelter transfer is before the scheduled morning"], "本轮还没到正式转收容的时间。删去 shelter_transfer，留在观察院写当前发生的事。"],
  [["Knowledge lacks a source", "Observation not earned"], "只记录本轮实际听见或看见的事实；判定失败时不得自行补发线索。"],
  [["Fast forward has no authorization", "Waiting does not authorize another action", "Time elapsed outside the authorized interval",
    "No elapsed time or actual interruption was established"], "核对玩家授权的时间和行动。等待只计算实际等候的分钟数，遇到问题或相遇就停下，不替玩家赶路、入睡或选择；continue_narration 不额外推进时间。"],
  [["Epilogue cannot rewrite the established outcome", "Unestablished story outcome", "Fate is still unresolved"], "沿用已成立的结局和骰值；命运仍未裁定时，不写生死结果，只写当场能确认的事实。"],
  [["Unexpected decision", "Regeneration cannot reopen a committed decision"], "如本轮玩家行动需要提议 decision，events 必须为空数组 []。已锁定的判定不得提议新的 decision，请按既定成败和后果接写。"],
  [["Narrated time advance needs a matching event", "Elapsed time overshoots the narrated period"], "按 calendar.clock 计算正文实际抵达的日期和时段。睡到次日清晨参照 minutes_until_next_dawn（即 06:00），别把清晨记成午后。使用 story_time_advanced，先记耗时再记发生于新时点的事件。"],
  [["Temple recognition needs contact"], '正文已在痘神庙当面认出翩翩。实际抵达事件之后补 {"type":"scene_contact","mode":"face_to_face","identified":true}。'],
  [["Targeted wait time does not match the narration", "Wait time does not match writer evidence"], "时间事件按 waited_minutes 的原值记，等候为零时省略。如果未提供此字段，则按正文明确写出的实际分钟数记。目标出现时就停，不能用授权上限代替实际耗时。"],
  [["Roll cannot affect the outcome"], "当前骰值范围无法改变结果。省略无实际成败差异的 decision，按已成立事实叙述。"],
  [["Teaching preconditions not met"], "检查是否仍在永定门队伍、玩家是否主动细听且教学尚未发生；条件未齐时省略教学判定。"],
  [["An alternative investigation needs prior corroboration"],
    "改线调查只可引用已经记录的独立见证；没有这项证据时删除调查事件。"],
  [["Out-of-character answer changes story"], "场外问答只用 ooc_answer 和空 events，省略 decision 与 presentation。"],
  [["Engine-owned block kind", "Event is engine-owned or outside the current story scope"],
    "删除引擎负责的正文块或事件；只提议本轮实际发生的故事事件，玩家输入、骰值和结束控制由引擎处理。"],
  [["Invalid calendar or scene transition"], "本局的时日、地点或前置事件尚未支持这项变化，请删去未成立的事件，核对当前 calendar.established。"],
  [["Malformed narrative"], "请逐项核对 blocks、events 与 response_point 的类型、必填字段和枚举值，提交一个完整的提案。"],
];

function privateProposalMetadata(error: InvalidProposal): boolean {
  return error.message === "Private narrative material" && [
    "Private narrative material (response_point)", "Private narrative material (fact)", "Private narrative material (decision)",
  ].includes(error.internalReason);
}

function retryableRejection(error: unknown, ctx: StoryContext): { reason: string; correction: string } | undefined {
  if (error instanceof WriterOutputError) {
    const correction = ctx.command.command_type === "ooc_question"
      ? '只返回 {"blocks":[{"kind":"ooc_answer","text":"答复"}]}。'
      : ctx.command.command_type === "fast_forward"
        ? "只输出 blocks 和顶层 waited_minutes。整数分钟须在获准上限内，不写进正文。各块只用 kind、text 和对白的可选 speaker。"
        : '旁白只写 {"kind":"narration","text":"正文"}；对白只写 kind、text 与可选 speaker。删掉块内外其余属性，不填说话者名字、语气、分析或任何事件数据。';
    return { reason: error.message, correction };
  }
  if (error instanceof ProposalRejection) return { reason: error.internalReason!, correction: error.correction };
  if (error instanceof ModelError && error.code === "INVALID_PROPOSAL") {
    return { reason: error.internalReason ?? "Invalid narrative proposal", correction: fallbackCorrection };
  }
  if (!(error instanceof InvalidProposal)) return;
  if (error.internalReason === reconciliationRejection + "missing_speaker") {
    return { reason: error.internalReason, correction: reconciliationSpeakerCorrection };
  }
  if (error.internalReason === reconciliationRejection + "unavailable") {
    return { reason: error.internalReason, correction: "当前状态尚不能记录和解。删除 reconciliation_spoken，保留正文和实际待答问题。" };
  }
  if (error.internalReason === reconciliationRejection + "not_started") {
    return { reason: error.internalReason, correction: "和解还未记过第一段话。只记录她本轮实际说开的内容，令 settled 为 false。" };
  }
  if (error.message === "Fast forward continued past a player choice" ||
      (error.message === "Narration must end at the pending question" && ctx.command.command_type === "fast_forward")) {
    return { reason: error.internalReason, correction: forwardQuestionCorrection };
  }
  if (error.message === "Time elapsed outside the authorized interval" && ctx.command.command_type === "player_action") {
    return { reason: error.internalReason,
      correction: "只记录玩家实际授权且本轮确实发生的时间消耗，累计不超 action_time_limit_minutes。没有明显耗时就省略时间事件。" };
  }
  if (privateProposalMetadata(error)) {
    return { reason: error.internalReason,
      correction: "删去回应点、记忆和判定描述中本轮玩家尚未获悉的身份、私记或后台资料。正文保持原样。" };
  }
  const known = domainCorrections.find(([messages]) => messages.includes(error.message));
  if (!known) return { reason: error.internalReason, correction: fallbackCorrection };
  // Engine-owned private diagnostics retain the exact rule. Only a contract enum can enter the model feedback.
  const event = / \(([a-z_]+)\)/.exec(error.internalReason)?.[1];
  const eventType = event && WorldEventSchema.optionsMap.has(event) ? event : undefined;
  if (error.message === "Unestablished story outcome" && eventType === "pianpian_departed") {
    return { reason: error.internalReason, correction: departureEvidenceInstructions +
      "先核对本局已离府且未离京的状态；前置条件不成立或尚未离开就删去该事件。" };
  }
  if (error.message === "Invalid calendar or scene transition" && eventType === "scene_moved" &&
      ctx.state.ending?.left_estate && !ctx.state.ending.departed_via) {
    return { reason: error.internalReason, correction: "同一次同行离京只提交 pianpian_departed，它会同时更新地点。去掉对同一行动重复写的 scene_moved，正文停在实际离京。如果本轮只做普通移动，按实际目的地写 scene_moved。" };
  }
  const correction = eventType === "scene_contact" ? contactCorrection :
    known[1] + (eventType ? " 请核对事件 " + eventType + "。" : "");
  return { reason: error.internalReason, correction };
}

const writerCorrections = new Map([
  ["Narrator spoke for the player", "只描写玩家当场所见所闻和他人对白，不能替知宥开口、点头、选择或做动作。"],
  ["Waiting did not authorize a decision on the player's behalf", "只写等候期间当场可感知的变化，不替玩家做决定。"],
  ["Waiting did not authorize moving or sleeping", "从上一轮已经结束的地方开始，只写原地等候可见可闻的变化。不要补写签字、上楼、出门或睡去。"],
  ["Fast forward continued past a player choice", "NPC 确实向知宥提问时，在那句独立的对白块停下，之后不加任何正文。没有向知宥提问时，写清实际等候耗时。"],
  ["Face is out of sight", "隔墙只写能听见的话、声响和知宥这一侧的可见物。"],
  ["Private narrative material", "删除未可见、未获悉的事实、未辨真名和任何后台内容。仅用当场视听。"],
  ["Private reflection in player prose", "私下想法不能写成知宥可直接读到的事实，只写当面可见的外在表现。"],
  ["Absent character speech", "林翩翩此刻没有可见可闻的接触。不要替她说话，也不要假定已经相见。"],
  ["Narration goes backward in story time", "正文写回了早于当前场景的日期或时段。从当前时刻接续，旧事只作为回忆，不把它接成眼下发生。"],
  ["Temple first sight disclosed identity", "未恢复旧日记忆，玩家也尚未认出眼前女子。不要照用原稿的相认示例；请把本轮写成匿名初见。"],
  ["Historical correction changed the speaker", "保留该处原来的说话人。"],
  ["The historical correction was not applied", "把要求替换的文字全文用于同类型正文块，保留原来的人物身份。"],
  ["Fate is still unresolved", "停在实际离开当时。未知的病情结局和人物生死不写进正文。"],
]);

function writerCorrection(error: unknown, proposal: NarrativeProposal | undefined, ctx: StoryContext): string | undefined {
  if (error instanceof WriterReviewRejection) return error.correction;
  if (error instanceof InvalidProposal) {
    if (error.internalReason === reconciliationRejection + "missing_speaker") return reconciliationSpeakerCorrection;
    if (error.message === "The historical correction was not applied" && proposal?.decision && ctx.fact_edit &&
        proposal.blocks.some(block => block.kind === ctx.fact_edit!.kind && block.text === ctx.fact_edit!.replacement)) return;
    if (privateProposalMetadata(error)) return;
    return writerCorrections.get(error.message);
  }
  if (error instanceof ProposalRejection && /^(?:proposal blocks\[|proposal block reveals unknown speaker identity)/u.test(error.internalReason ?? "")) {
    return "检查全篇正文，删除标记、越界说话人和未辨身份；只输出当前实际可感知的纯文本。";
  }
}

const stageLimits = { writer: 3, extractor: 3 };

export function createModelNarrator(
  models: ModelService, index: StoryIndex, getSettings: () => Promise<ModelSettings | null>,
  onRequest?: (trace: NarrativeTrace) => void,
  onRejectedProposal?: (ctx: StoryContext, reason: string) => Promise<boolean | void>,
): Narrator {
  return {
    async propose(ctx, signal, validate, onStage) {
      const prompt = await buildStoryContext(index, ctx).catch((error: unknown) => {
        if (error instanceof ZodError) throw new ModelError("GENERATION_FAILED", "story context schema: " + summarizeZodIssues(error.issues));
        if (error instanceof Error && sourceErrorCodes.has(error.message)) {
          throw new ModelError("GENERATION_FAILED", "story context source: " + error.message);
        }
        throw error;
      });
      onRequest?.(prompt.trace);
      const settings = await getSettings();
      const command = ctx.command;
      const mode = command.command_type === "ooc_question" ? "ooc" : command.command_type === "fast_forward" ? "wait" : "story";
      const waitLimit = command.command_type === "fast_forward" ? fastForwardBudget(ctx.state, command.payload.minutes) : 0;
      const attempts = { writer: 0, extractor: 0 };
      const corrections = { writer: new Set<string>(), extractor: new Set<string>() };
      let blocks: NarrativeProposal["blocks"] | undefined;
      let waitedMinutes: number | undefined;
      const checkCancelled = () => {
        if (signal?.aborted) throw new ModelError("GENERATION_FAILED", "narrator request cancelled");
      };
      for (;;) {
        checkCancelled();
        const stage = blocks ? "extractor" : "writer";
        const dialogue = blocks ? dialogueReference(blocks, ctx.command.command_type === "fast_forward") : undefined;
        const system = blocks ? prompt.extractor.system : prompt.writer.system;
        const stageCorrections = corrections[stage];
        const notes = prompt.extractor.context;
        const choices = blocks ? buildEventChoices(notes.turn_preset, notes.calendar.scene_locations) : [];
        const userContext = blocks ? JSON.stringify({ ...notes, blocks,
          ...(ctx.command.command_type === "fast_forward" ? {
            fast_forward_question_option: dialogue ? { block: blocks.length, question: dialogue } : null,
            ...(waitedMinutes === undefined ? {} : { waited_minutes: waitedMinutes }),
          } : {}),
          event_choices: choices.map(({ choice, meaning }) => ({ choice, meaning })) }) : prompt.writer.user;
        const user = stageCorrections.size
          ? JSON.stringify({ ...JSON.parse(userContext), 上一份回复未通过校验: [...stageCorrections] })
          : userContext;
        if (system.length + user.length > maxNarrativePromptCharacters) {
          throw new ModelError("GENERATION_FAILED", "narrative request exceeds context size limit");
        }
        attempts[stage]++;
        let proposal: NarrativeProposal | undefined;
        try {
          onStage?.(stageCorrections.size > 0 ? "repairing" : stage === "writer" ? "writing" : "extracting");
          const text = await models.generate(settings, system, user, signal, "json", stage);
          checkCancelled();
          if (stage === "writer") {
            const draft = parseWriterDraft(text, mode);
            waitedMinutes = draft.waited_minutes;
            if (waitedMinutes !== undefined && waitedMinutes > waitLimit) {
              throw new WriterOutputError("writer wait exceeds authorized interval");
            }
            blocks = draft.blocks;
            if (!ctx.fact_edit) trimWriterSignoff(blocks);
            if (mode !== "ooc") continue;
            proposal = validateProposal({ blocks, events: [], response_point: { type: "free_action" }, sources: [] }, ctx);
          } else {
            proposal = await extractProposal(text, blocks!, ctx, prompt.trace, choices, notes.illustration_options.length > 0, dialogue,
              waitedMinutes);
          }
          checkCancelled();
          validate?.(proposal);
          if (mode !== "ooc") {
            const missing = missingTeachingDecision(proposal, ctx, notes.turn_preset) ?? missingGateRiskDecision(proposal, notes.turn_preset);
            if (missing) throw new ProposalRejection(missing.reason, missing.correction);
          }
          return proposal;
        } catch (error) {
          checkCancelled();
          const rejected = retryableRejection(error, ctx);
          if (!rejected) throw error;
          const rewrite = writerCorrection(error, proposal, ctx);
          const next = stage === "writer" || rewrite ? "writer" : "extractor";
          if (attempts[next] >= stageLimits[next]) {
            throw new ModelError("INVALID_PROPOSAL", "proposal retries exhausted: " + rejected.reason);
          }
          let current: boolean | void = true;
          try { current = await onRejectedProposal?.(ctx, rejected.reason); }
          catch { /* Failure to record diagnostics cannot consume a repair attempt. */ }
          checkCancelled();
          if (current === false) throw new ModelError("INVALID_PROPOSAL", rejected.reason);
          if (next === "writer") {
            blocks = undefined;
            waitedMinutes = undefined;
            // Both stages are capped; a replacement draft gets its own extraction budget.
            attempts.extractor = 0;
            corrections.extractor.clear();
          }
          corrections[next].add(rewrite ?? rejected.correction);
        }
      }
    },
  };
}
