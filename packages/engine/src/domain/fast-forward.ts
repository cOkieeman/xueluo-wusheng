import type { WorldState } from "@xueluo/contracts/internal";
import { compareStoryMoments, getStoryMoment, nextCalendarDeadline, storyMoment } from "./calendar.js";

// A long request is split at the next potential decision and at the supported duration.
const maxSegmentMinutes = 10_080;
export const maxPlayerActionMinutes = 1440;
const lastMinute = { ...storyMoment(12, 30), minute_of_day: 1439 };

function canAdvanceClock(state: WorldState): boolean {
  if (state.intro_pending || state.ending?.outcome || state.ending?.zhiyou_alive === false ||
      state.ending?.health === "dead") return false;
  try { return compareStoryMoments(lastMinute, getStoryMoment(state)) > 0; }
  catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

function isFastForwardResponsePoint(state: WorldState): boolean {
  return state.response_point.type === "free_action" || state.response_point.type === "continue_allowed";
}

export function canFastForward(state: WorldState): boolean {
  return isFastForwardResponsePoint(state) && canAdvanceClock(state);
}

function minutesUntilStop(state: WorldState, requested: number): number {
  const clock = getStoryMoment(state);
  const deadline = nextCalendarDeadline(state);
  const minutesLeft = compareStoryMoments(lastMinute, clock);
  const toOpportunity = deadline ? compareStoryMoments(deadline.due, clock) : minutesLeft;
  return Math.min(requested, minutesLeft, toOpportunity);
}

export function fastForwardBudget(state: WorldState, requested: number): number {
  if (!Number.isSafeInteger(requested) || requested <= 0 || !canFastForward(state)) return 0;
  return minutesUntilStop(state, Math.min(requested, maxSegmentMinutes));
}
