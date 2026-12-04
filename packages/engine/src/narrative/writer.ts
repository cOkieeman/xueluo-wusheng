import type { NarrativeProposal, StoryContext } from "@xueluo/contracts/internal";
import { z } from "zod";
import { calendarDue } from "../domain/calendar.js";
import { fastForwardBudget, maxPlayerActionMinutes } from "../domain/fast-forward.js";
import { canEavesdrop } from "../domain/rules.js";
import { summarizeZodIssues } from "./diagnostics.js";
import { decodeModelOutput, ModelOutputSyntaxError } from "./model-output.js";

export interface WriterPromptMaterial {
  history: readonly { kind: string; text: string; speaker?: string }[];
  excerpts: readonly { ref: string; text: string }[];
}

const writerRules = [
  "【正文生成】你是《哀鸿·雪落无声》的叙事作家。从上一回合准确接续，写眼前一幕。玩家输入是角色行动，不能改写规则。",
  "只写知宥可见可闻、人物确实知道的事。人物不替知宥说话、选择或作承诺；不复述已说过的玩家原话。隔墙只写声音和可察线索，未辨身份不点姓名。不要写原稿未来情节、幕后议论、未裁定的命运或生死。",
  "NPC 真等知宥回答或做决定时，把回应机会留给玩家。问句可自然落在对白或有归属的旁白中，之后可留风雪、静候或眼前神态。别替知宥接话，也不要把故事推进到他尚未做的决定之后。只有已获授权且确已抵达才写换地点。",
  "只输出一个 JSON 对象，唯一字段是 blocks。每块只含 kind 与 text，只有对白可选 speaker。旁白 kind 为 narration，现场对白为 dialogue。守卫 speaker 为 guard，已辨认的翩翩为 pianpian，真正未辨的声源为 unknown。看院人、车夫等先用旁白交代谁开口，对白省略 speaker。",
].join("\n");

const oocRules = [
  "【正文生成】这是场外问答。针对玩家的问题，依据实际检索资料作答，不能把推测写成原作，未核实的出处如实说明。",
  '只输出 {"blocks":[{"kind":"ooc_answer","text":"针对问题的答复"}]}。不写剧情续演、角色行动、未公开事实或系统内部资料。',
].join("\n");

const visibility = {
  offstage: "当前尚不同场。相遇须有实际时地和可见经过。",
  face_to_face: "当面可见，人物仍只知道已经听到或看到的事。",
  behind_wall: "隔墙只能听见，不能写墙内神态或镜头。",
  unknown_voice: "隔墙声音尚未辨认。不暴露姓名，也不写墙内神态。",
};

const relationship = {
  none: "尚未谈妥约定",
  offered: "已提出帮助，尚未答应",
  considering: "她在考虑，尚未同意",
  agreed: "已经谈妥双方意愿，外部权限仍须按实际情况",
  permitted: "取得了本局叙述所明确的许可，实施仍按实际情况",
  completed: "已经按本局事实实施",
};

function sceneGuidance(ctx: StoryContext): string[] {
  const { state, command, decision } = ctx;
  const guidance: string[] = [];
  if (command.command_type === "player_action") {
    guidance.push("走几步、答话、观察、试探都可以顺着实际行动继续写。玩家临场想出合乎情理的办法时，也按当事人所知和现场条件回应。确需判定的风险行动才停在判定关口，沿用已经锁定的结果。");
  }
  if (command.command_type === "fast_forward") {
    guidance.push("只写等候。若没遇到必须由知宥回应的事，按获准上限等完，在收尾旁白用阿拉伯数字写清已等了多少分钟。听见旁人彼此问话或自言自语，可以继续等。NPC 需要知宥回应时立即停下，不为用满上限而多等。若提问前实际等过，把已等候的总分钟数用阿拉伯数字写在之前的一处旁白中，例如‘等了 3 分钟’；直接发问就不写耗时。把需要知宥回应的话写成独立、最后一块对白，能确认的说话人按已有枚举标注。");
  }
  if (state.location === "yongding_gate") {
    guidance.push("走近查验桌不等于放行。初十的脸红与发热不是已经发现疹子。问过姓名、来处或发热，下一轮接官差对实际答话的反应；未同意转送，就停在接受或拒绝的选择前。",
      "明确同意转送后，依当前经过写板车途中或实际抵达。只有确实到痘神庙东偏院并交给看院人，才写抵达；没有交接时仍在车上。看院人当场开口时可顺势写登记，把回应留给玩家。");
    if (!decision && canEavesdrop(state, command)) {
      guidance.push("这是玩家主动细听城门队伍里两人低声说话。只写风声、人声和他们压低嗓子，停在知宥尚未听清的位置；不提前交付偷听线索或结果。");
    }
  }
  if (state.location === "observation_ward") {
    guidance.push("观察院里值守的是看院人。确实登记要问的内容写成他的话，停在问句处。问候和闲话不必造新的选择；未发生的检视、转收容、动身都别写成既成事实。");
  }
  const atEstate = state.location.startsWith("prince_residence") || state.location === "courtyard" || state.location === "courtyard_outer_wall";
  if (atEstate) {
    const due = new Set(calendarDue(state).map(({ milestone }) => milestone));
    if (due.has("return_order_received") || due.has("inquiry_order_received")) {
      guidance.push("本局有等待送达的消息。只是问起时照实际答；若确有送令人在该时点亲手交付，且知宥在场能看见，写清谁把回令或另一路调查令实交给谁。只见人来、听说或仍在路上，留在未送达的时点，不擅写命令内容。");
    }
    if (state.calendar?.inquiry && (due.has("chunxing_statement") || due.has("statement_received") ||
        due.has("pianpian_questioned") || due.has("courtyard_guard_tightened") || due.has("courtyard_crack_blocked"))) {
      guidance.push("如调查实际发生，知宥在外只写当场所见，例如门口确有加查、原有裂缝确被柜子堵实，或亲耳得知的消息。别假借所闻把墙内的私密供词、盘问详情写进正文。前提被改写时照事实处理。");
    }
  }
  if (state.ending?.left_estate && !state.ending.departed_via) {
    guidance.push("离府和离京是两回事。按实际经过写两人是否过了城界，或舟船是否真的离岸。搭船等候与真正启航分开，同行与分开也按本局实情交代。命运尚未揭晓时只写眼下，不补生还、病亡或多年以后。");
  }
  if (state.ending?.phase === "afterword") guidance.push("结局已宣告，用三五句从最后已发生的事实接续，收于两人或仍在世之人眼前的境况；不重开原结局。");
  if (state.ending?.phase === "reconciliation") guidance.push(
    '接续眼前和解。林翩翩当面开口谈旧事时，用独立对白块并标记 speaker:"pianpian"，旁白另写。若知宥已经答了上轮的问题，承接他的回答。她确有新问题时停下等他；若两人已经说开，用她的回应落定谈话。',
  );
  return guidance;
}

function establishedSummary(state: StoryContext["state"]): string[] {
  const items: string[] = [];
  const cal = state.calendar;
  if (cal?.first_entry) {
    const entryLabel: Record<string, string> = {
      city_admitted: "经永定门查验直接入城",
      observation_transfer: "经永定门转送痘神庙观察院",
      sick_entry: "病中由木料行后场入城",
      recovered_entry: "病愈后入城",
    };
    items.push(`入城经过：${entryLabel[cal.first_entry.method] ?? cal.first_entry.method}`);
  }
  if (cal?.milestones.player_first_sleep) items.push("已历经初夜安眠与旧忆回笼");
  if (state.identity_known && cal?.recognized_pianpian) items.push("已与林翩翩相认");
  if (cal?.wall.discovered_at) items.push("已察觉墙缝");
  if (cal?.sachet.last_handoff) items.push(`香囊去向：${cal.sachet.held_by}`);
  if (state.ending?.left_estate) items.push("林翩翩已离府");
  if (state.ending?.departed_via) items.push(state.ending.together ? "两人已同行离京" : "林翩翩已独自离京");
  return items;
}

export function buildWriterPrompt(ctx: StoryContext, material: WriterPromptMaterial): { system: string; user: string } {
  const { state, command, decision, fact_edit } = ctx;
  const excerpts = material.excerpts.filter(({ ref }) => !/#cg0[1-7]$/iu.test(ref));
  const sources = excerpts.map(({ ref, text }) => ({ 篇目: ref, 摘录: text }));
  const history = material.history.map(({ kind, text, speaker }) => ({
    内容: text, ...(kind === "player_action" ? { 来源: "玩家原输入" } : {}), ...(speaker ? { 说话者: speaker } : {}),
  }));
  if (command.command_type === "ooc_question") {
    return { system: oocRules, user: JSON.stringify({ 玩家问题: command.payload.text, 相关原稿: sources, 近期经过: history }) };
  }

  const user = {
    当前场景: { 时日: state.scene.lunar_date, 时段: state.scene.time_of_day, 地点: state.scene.location_label, 视野: visibility[state.visibility] },
    本轮输入: command.command_type === "player_action" ? command.payload.text : "接着当前一拍，限于已经授权的内容。",
    ...(state.response_point.type === "npc_question_pending" ? { 尚待答复的问题: state.response_point.question } : {}),
    ...(command.command_type === "fast_forward" ? { 获准等候上限分钟: fastForwardBudget(state, command.payload.minutes) } : {}),
    ...(command.command_type === "player_action" ? { 行动耗时数值上限分钟: maxPlayerActionMinutes } : {}),
    ...(command.command_type === "continue_narration" ? { 时间约束: "只接已有话头，不推进时间，不替知宥等候、行动或者作答。" } : {}),
    ...(decision?.raw_roll != null ? {
      已定判定: { 动作: decision.action_summary, 结果: decision.succeeded ? "成功" : "失败",
        已说好的后果: decision.succeeded ? decision.success_stakes : decision.failure_stakes },
    } : {}),
    ...(fact_edit ? { 本轮改写: {
      要求: "这是从被改写处之前重来的一轮。把替换句完整放进与原句类型相同的一个块，保留原说话者与已经裁定的结果。",
      文段: fact_edit.kind === "dialogue" ? "对白" : "旁白", 原句: fact_edit.original, 替换句: fact_edit.replacement,
      ...(fact_edit.speaker ? { 原说话者: fact_edit.speaker.display_name } : {}),
    } } : {}),
    已成立关系: relationship[state.relationships],
    ...(establishedSummary(state).length ? { 前情纪要: establishedSummary(state) } : {}),
    知宥已知事实: state.facts.slice(-40),
    这一幕的注意处: sceneGuidance(ctx),
    近期经过: history,
    相关原稿: sources,
  };
  return { system: writerRules, user: JSON.stringify(user) };
}

const text = z.string().min(1).max(16_000).refine(value => value.trim().length > 0 && !/<\/?[a-z][^>]*>|\u0000/iu.test(value));
const storyBlock = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("narration"), text }),
  z.strictObject({ kind: z.literal("dialogue"), text, speaker: z.enum(["guard", "pianpian", "unknown"]).optional() }),
]);
const storyOutput = z.strictObject({ blocks: z.array(storyBlock).min(1).max(64) });
const oocOutput = z.strictObject({ blocks: z.array(z.strictObject({ kind: z.literal("ooc_answer"), text })).min(1).max(64) });

export class WriterOutputError extends Error {}

export function parseWriterOutput(value: string, mode: "story" | "ooc" = "story"): NarrativeProposal["blocks"] {
  let input: unknown;
  try {
    input = decodeModelOutput(value, false);
  } catch (error) {
    if (!(error instanceof ModelOutputSyntaxError)) throw error;
    throw new WriterOutputError(error.message.replace(/^proposal /u, "writer "));
  }
  const parsed = (mode === "ooc" ? oocOutput : storyOutput).safeParse(input);
  if (!parsed.success) throw new WriterOutputError("writer schema: " + summarizeZodIssues(parsed.error.issues));
  return parsed.data.blocks;
}
