import type { StoryContext, WorldState } from "@xueluo/contracts/internal";
import { calendarDue, calendarHas, getStoryMoment } from "../domain/calendar.js";
import { possibleIllustrations, type IllustrationId } from "../domain/scene-illustrations.js";

// Author's chapter titles, in v20.0 source order within each subject.
export const locationChapters: Record<WorldState["location"], readonly string[]> = {
  yongding_gate: [], // The gate's specific tutorial and free-action chapters are selected in buildStoryContext.
  road: ["5.1c 主动退队与城外一两日"],
  reception_shelter: ["5.2a 被送出城以后"],
  observation_ward: ["5.2 转送、观察与城中住宿", "抵达与值守"],
  lumberyard: ["5.2b 病中入城：木料行后场"],
  pox_temple: ["3.5 保证相遇表"],
  pox_temple_laundry: ["5.3a 二月十一 那一眼"],
  huode_temple: ["火德观与二月十三的法事"],
  city_street: ["5.6 调查与分阶段线索"],
  clothing_shop: ["5.4 衣饰铺与戏院"], theater: ["5.4 衣饰铺与戏院"],
  prince_residence: ["5.7 入府与府中活动", "三、门内的方位与兽视"],
  prince_residence_doorway: ["四、递话与书信", "六、她准备怎样说一句私话"],
  prince_residence_grooming: ["5.8 十五夜宴"],
  courtyard: ["迁入后的日常", "公开求见、请医与承担照护"],
  courtyard_outer_wall: ["迁入后的日常", "知道院门后，怎样和她说上话"],
  outside_beijing: ["5.10 离城与后续安顿"],
};

export const eventChapters = {
  gate: "第四段 临到城门", firstSleep: "5.3 首次真正睡眠（记忆恢复）", rendezvous: "5.3b 二月十二 她回到墙边",
  oldLin: "5.5 老林头的初遇与十五以后", sachet: "5.11 香囊", outing: "5.8 十五夜宴",
  onset: "D0到D＋7受令前", security: "D＋7交接原有安排，D＋8到岗执行", questions: "D＋8提讯和D＋10问翩翩",
  orders: "D＋1问事和D＋7接令", courtyardMeasures: "D＋7交接、D＋8收紧、D＋10问话后三步",
  reportedDeath: "多铎死后复核与回报", leaving: "身体与离开", river: "三、二月下旬河开",
  fate: "2.5 命运骰", ending: "7.1 分类", unnamed: "7.2 无名线", afterword: "7.4 收束方式",
  timing: "1.4 场景呈现与时间",
} as const;

export function sceneChapters(ctx: StoryContext, text: string) {
  const { state } = ctx;
  const chapters = new Set<string>(locationChapters[state.location]);
  const date = getStoryMoment(state).date;
  const ending = state.ending;
  if (state.location === "yongding_gate" &&
      (state.response_point.type === "npc_question_pending" ||
        /临到|走到门|继续排队|守卫|官差|当差|查验|查问|桌边|门洞|排到|轮到|受查|上前|板车|转送/u.test(text))) {
    chapters.add(eventChapters.gate);
  }
  if (state.location === "yongding_gate" && ctx.command.command_type === "player_action" &&
      /板车|转送|观察院|看院人|跟车夫/u.test(text)) {
    chapters.add("板车行到庙门");
    chapters.add("抵达与值守");
  }
  if (/客栈|客店|投宿|住宿|住店|住处|掌柜|安歇|歇脚|睡|过夜/u.test(text)) {
    chapters.add("三、住处与登记");
    if (!calendarHas(state, "player_first_sleep")) chapters.add(eventChapters.firstSleep);
  }
  if (date.month === 2 && (date.day === 11 || date.day === 12) &&
      (["pox_temple", "pox_temple_laundry", "observation_ward"].includes(state.location) ||
        /痘神庙|上香|烧香|进庙|礼佛|祈福/u.test(text))) {
    chapters.add("5.3a 二月十一 那一眼");
    if (date.day === 12) chapters.add(eventChapters.rendezvous);
  }
  if (/老林头|火德观/.test(text)) chapters.add(eventChapters.oldLin);
  if (/香囊/.test(text)) chapters.add(eventChapters.sachet);
  if (/花朝|赴宴|献舞/.test(text) && date.month === 2 && date.day === 15) chapters.add(eventChapters.outing);
  const atCourtyard = state.location === "courtyard" || state.location === "courtyard_outer_wall";
  if (atCourtyard || state.location.startsWith("prince_residence")) {
    if (!ending?.left_estate && !ending?.departed_via && ending?.health !== "dead") {
      const inquiry = state.calendar?.inquiry;
      const due = calendarDue(state).map(({ milestone }) => milestone);
      if (due.includes("return_order_received") || due.includes("inquiry_order_received")) chapters.add(eventChapters.orders);
      if (inquiry?.basis.kind === "original" && calendarHas(state,"doduo_illness_death")) chapters.add(eventChapters.reportedDeath);
      else if (inquiry?.basis.kind === "original" &&
          (calendarHas(state,"chunxing_questioned") || calendarHas(state,"pianpian_questioned"))) {
        chapters.add(eventChapters.questions);
        chapters.add(eventChapters.courtyardMeasures);
      } else if (inquiry && (calendarHas(state,"inquiry_order_received") || due.includes("inquiry_order_received"))) {
        chapters.add(eventChapters.security);
      } else if (calendarHas(state,"doduo_onset") || due.includes("doduo_onset")) {
        chapters.add(eventChapters.onset);
      }
    }
    if (atCourtyard && /离府|出院|带你走|跟我走/.test(text)) chapters.add(eventChapters.leaving);
  }
  if (/渡口|登船|河开|水路/.test(text)) chapters.add(eventChapters.river);
  if (ending?.left_estate || ending?.departed_via) {
    if (!ending.departed_via) chapters.add(eventChapters.leaving);
    if (ending.health === "ill_at_risk") chapters.add(eventChapters.fate);
    if (ending.departed_via) chapters.add(eventChapters.ending);
    if (ending.outcome === "UNNAMED") chapters.add(eventChapters.unnamed);
    if (ending.phase !== "playing") chapters.add(eventChapters.afterword);
  }
  if (ctx.command.command_type === "fast_forward" || /快进|等到|休息至/.test(text)) chapters.add(eventChapters.timing);
  return chapters;
}

// Load the original row when it could apply on arrival. Final approval uses the reached state and actual narration.
export function illustrationsForRequest(ctx: StoryContext, input: string) {
  const ids = new Set<IllustrationId>();
  if (ctx.command.command_type === "ooc_question" || ctx.state.intro_pending) return ids;
  for (const id of possibleIllustrations(ctx.state)) ids.add(id);
  if (ctx.command.command_type !== "player_action") return ids;
  const { date, minute_of_day } = getStoryMoment(ctx.state);
  const actualMove = /去|来到|前往|走(?:近|向|进|到)|进(?:府|门|殿|庙)|看(?:向|见)|望(?:向|见)|站到|凑近|见她|上香|烧香|礼佛|祈福/u.test(input);
  if (actualMove && date.month === 2) {
    if (date.day === 11 && /拾衣|晾衣/.test(input)) ids.add("cg01");
    if ((date.day === 11 || date.day === 12) && /痘神庙|拜神|礼拜|神像|殿里|上香|烧香|进庙|庙里|礼佛|祈福/u.test(input)) { ids.add("cg02"); ids.add("cg03"); }
    if ((date.day === 13 || date.day === 14) && /乔装|法事|道士|王府/.test(input)) ids.add("cg04");
    if (date.day === 15 && minute_of_day >= 1080 && minute_of_day < 1200 && /王府|献舞|梳妆/.test(input)) ids.add("cg05");
  }
  return ids;
}
