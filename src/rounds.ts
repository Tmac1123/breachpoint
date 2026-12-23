import type { Team } from './agent';

/**
 * How a round match is laid out, after today's Counter-Strike:
 * - Classic follows Premier: halves of 12 rounds, 13 wins. 12-12 goes to one overtime of 3 + 3
 *   rounds, where 16 wins; 15-15 is a draw.
 * - Wingman: halves of 8, 9 wins, 8-8 is a draw.
 * Sides swap at half time and in the middle of overtime. Overtime itself starts on the sides the
 * second half ended on. Every half starts over: fresh money, no guns kept, loss pay back to the start.
 */
export interface RoundFormat {
  /** Rounds in a half. */
  half: number;
  /** Rounds in a half of overtime; 0 means a level score is a draw. */
  ot: number;
}

export const HALF_MONEY = 800;
export const OT_MONEY = 10000;

export interface Period {
  kind: 'first' | 'second' | 'ot1' | 'ot2';
  /** First and last round of this half. */
  start: number;
  end: number;
  /** Teams change sides just before this half. */
  swap: boolean;
  /** What everyone starts it with. */
  money: number;
}

export function periodOf(f: RoundFormat, round: number): Period {
  const h = f.half, o = f.ot;
  if (round <= h) return { kind: 'first', start: 1, end: h, swap: false, money: HALF_MONEY };
  if (round <= 2 * h || !o) return { kind: 'second', start: h + 1, end: 2 * h, swap: true, money: HALF_MONEY };
  if (round <= 2 * h + o) return { kind: 'ot1', start: 2 * h + 1, end: 2 * h + o, swap: false, money: OT_MONEY };
  return { kind: 'ot2', start: 2 * h + o + 1, end: 2 * h + 2 * o, swap: true, money: OT_MONEY };
}

/** Rounds needed to win from here: 13, or 16 once it is in overtime (Classic). */
export const target = (f: RoundFormat, played: number) => (f.ot && played >= 2 * f.half ? f.half + f.ot + 1 : f.half + 1);

/** Has the match been decided at this score? */
export function verdict(f: RoundFormat, s: { attack: number; defend: number }): Team | 'draw' | null {
  const played = s.attack + s.defend;
  // the 24th round can only level it or have been won before, so the target of the round just played counts
  const need = target(f, played - 1);
  if (s.attack >= need) return 'attack';
  if (s.defend >= need) return 'defend';
  return played >= 2 * f.half + 2 * f.ot ? 'draw' : null;
}

/** One more round and this team has won. */
export const matchPoint = (f: RoundFormat, s: { attack: number; defend: number }, t: Team) => s[t] === target(f, s.attack + s.defend) - 1;
