import type { PresentationSuggestion, WorldState } from "@xueluo/contracts/internal";
import { calendarFor, calendarHas, getStoryMoment } from "./calendar.js";

// Original PNG IHDR dimensions. The keys and observation tokens are private authoring vocabulary.
export const illustrations = {
  cg01: { width: 1344, height: 896, observed: "laundry_mutual_glance" },
  cg02: { width: 928, height: 1232, observed: "temple_prayer_distant_back" },
  cg03: { width: 928, height: 1232, observed: "temple_prayer_near_profile" },
  cg04: { width: 1672, height: 941, observed: "disguised_crowd_sighting" },
  cg05: { width: 1344, height: 896, observed: "grooming_before_dance" },
  cg06: { width: 1024, height: 1536, observed: "low_and_thoughtful" },
  cg07: { width: 1536, height: 1024, observed: "shared_life_outside" },
} as const satisfies Record<Exclude<PresentationSuggestion["kind"], "pianpian_expression">,
  { width: number; height: number; observed: PresentationSuggestion["observed"] }>;
export type IllustrationId = keyof typeof illustrations;

/** Conditions at the point depicted, evaluated from accepted branch facts. */
export function possibleIllustrations(state: WorldState): IllustrationId[] {
  const ending = state.ending;
  if (state.visibility === "behind_wall" || state.visibility === "unknown_voice") return [];
  if (state.location === "outside_beijing" && ending?.phase === "afterword" && ending.left_estate &&
      ending.departed_via && ending.together && ending.zhiyou_alive && ending.outcome &&
      ["HE", "PE", "UNNAMED", "OTHER"].includes(ending.outcome) &&
      ending.health !== "ill_at_risk" && ending.health !== "dead") return ["cg07"];
  if (state.visibility !== "face_to_face") return [];
  const { date, minute_of_day } = getStoryMoment(state);
  switch (state.location) {
    case "pox_temple_laundry":
      return date.month === 2 && date.day === 11 ? ["cg01"] : [];
    case "pox_temple":
      return date.month === 2 && (date.day === 11 || date.day === 12) ? ["cg02", "cg03"] : [];
    case "prince_residence":
    case "prince_residence_grooming":
      if (date.month === 2 && date.day === 15 && minute_of_day >= 1080 && minute_of_day < 1200 &&
          calendarHas(state, "flower_festival_grooming")) return ["cg05"];
      if (state.location === "prince_residence" && date.month === 2 && (date.day === 13 || date.day === 14) &&
          calendarFor(state).disguised_residence_visit) return ["cg04"];
      return [];
    case "courtyard":
    case "prince_residence_doorway":
      return state.identity_known && (state.cg06_doorway || state.location === "prince_residence_doorway") &&
        ["none", "offered", "considering"].includes(state.relationships) ? ["cg06"] : [];
    default: return [];
  }
}

// The private observation, scene facts and a matching, actually narrated sight must all agree.
// Keep distant temple prayer distinct from the near profile. Dialogue, hearsay and intentions cannot supply a sight.
const features: Record<IllustrationId, RegExp[]> = {
  cg01: [/(?:拾|捡|收|攥|抱|拢|捧|抱起).{0,12}(?:衣|布衫)|衣(?:物|裳).{0,6}(?:间|堆)/u, /(?:抬|仰|举|扬).{0,3}(?:眼|脸|头)|望向你/u,
    /(?:四目|目光|视线).{0,8}(?:相接|相对|对上|撞|相遇|迎|相碰)|对视|你(?:们)?(?:也|正)?(?:看见|望见).{0,9}(?:她|这一眼)/u],
  cg02: [/(?:神像|塑像|神龛|殿中神|殿内|香案|神前)/u,
    /(?:上香|烧香|跪|叩|拜|祈愿|祈福)/u, /(?:背影|背对|背向|背朝|身影)/u],
  cg03: [/(?:合掌|合十|合手|持香|捧香|双掌.{0,5}(?:合|拢)|(?:跪|伏|拜).{0,7}(?:蒲团|拜垫)[^。！？\n]{0,12}双手合在身前|(?:低眉|垂眼|垂目).{0,8}(?:礼拜|祈愿|上香))/u,
    /(?:侧脸|侧颜|侧面|脸侧|容颜|(?:偏|侧)过来[^。！？]{0,6}半边脸)/u],
  cg04: [/(?:人群|人丛|人堆|众人|人影|人间的空隙)/u, /(?:望见|看见|瞥见|认出|看清|瞧见|看到了|望到)/u, /(?:她|翩翩|女子|姑娘)/u],
  cg05: [/(?:梳妆|对镜.{0,8}(?:梳|簪|妆)|梳发|描眉|簪花|挽髻|整妆|上妆)/u, /(?:舞|献艺|上场|登场)/u],
  cg06: [/(?:低落|黯然|伤心|垂眼|垂眸|低眉|垂下眼|眼圈.{0,3}红)/u,
    /(?:沉思|思量|思索|迟疑|踌躇|犹豫|想了想|静了.{0,3}(?:一会|片刻))/u],
  cg07: [/(?:两人|二人|你们|你和她|她和你|知宥和翩翩|你同她|她同你|她牵着你|你握着她)/u,
    /(?:城外|城郊|郊外|京外|京城之外|北京城外|村里|村中|乡间|船上|江南|河岸|渡口|落脚|歇脚|饭桌|生火|吃饭|趁早赶路|并肩走|住下)/u],
};
const unseen = /(?:如果|若(?:是|能)|倘(?:若|使)|假(?:如|使|若)|要是|仿佛|据说|听说|据闻|听闻|想象|梦见|想起|回想|从前|盼着|打算|将来|日后若|有朝一日|想去|也许|本可以|没(?:有|能)?(?:看|望|瞧|认)|看不(?:见|清)|未能看见)/u;
const negatedSight = /(?:没有|并未|未曾|还没|不曾|并不|尚未)[^，。！？；\n]{0,5}(?:抬眼|对视|看见|望见|瞧见|看清|合掌|合十|合手|合在身前|垂目|跪|伏.{0,7}(?:蒲团|拜垫)|礼拜|上香|烧香|持香|祈愿|祈福|梳妆|沉思|住下)/u;

export function supportsIllustration(id: IllustrationId, quote: string, narration: readonly string[]) {
  if (!quote) return false;
  const temple = id === "cg02" || id === "cg03";
  const actualSight = (text: string) => !unseen.test(text) && !negatedSight.test(text);
  const matching = (text: string) => features[id].every(condition => condition.test(text));
  if (!temple && !matching(quote)) return false;
  return narration.some(block => {
    const start = block.indexOf(quote);
    if (start < 0) return false;
    // Check the enclosing sentence, so extracting a fragment from "你没有看见……" cannot reverse its meaning.
    const prefix = block.slice(0, start).split(/[。！？\n]/u).at(-1) ?? "";
    const suffix = /[。！？\n]$/u.test(quote) ? "" : (block.slice(start + quote.length).split(/[。！？\n]/u)[0] ?? "");
    const sentence = prefix + quote + suffix;
    if (!actualSight(sentence)) return false;
    if (!temple || matching(sentence)) return true;
    // Keep the quote anchored and allow one adjacent sentence from its own paragraph.
    const left = block.slice(0, start - prefix.length);
    const right = block.slice(start + quote.length + suffix.length);
    if (/[。！？\n]/u.test(sentence.replace(/[。！？]$/u, ""))) return false;
    const previous = left.replace(/[。！？]$/u, "").split(/[。！？\n]/u).at(-1);
    const next = /^([。！？]?)([^。！？\n]+)/u.exec(right)?.[2];
    return [previous, next].some(neighbor => neighbor && actualSight(neighbor) && matching(sentence + "。" + neighbor));
  });
}
