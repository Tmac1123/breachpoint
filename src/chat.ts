/** Bot chat lines (our own). Bots say one now and then; the setting turns them off. */
const LINES = {
  killYou: ['too slow', 'nice try', 'saw you coming', 'check your corners', 'that angle is mine', 'better luck next round', 'sit', 'heard your steps a mile off'],
  diedToYou: ['nice shot', 'lucky', 'ok that was clean', 'how', 'wow', 'next time', 'my mouse slipped', 'gg that one'],
  wonRound: ['ez round', 'too easy', 'next', 'that is how it is done', 'keep it up team', 'one more like that'],
  lostRound: ['reset, we got this', 'eco next', 'unlucky', 'we go again', 'my bad'],
  teamKill: ['nice one', 'good shot', 'clean', 'well played'],
  matchStart: ['glhf', 'gl hf', 'good luck all', 'lets go'],
  matchWon: ['gg', 'gg wp', 'ggs'],
  matchLost: ['gg', 'gg wp', 'next time'],
};
export type ChatEvent = keyof typeof LINES;
export function chatLine(ev: ChatEvent) {
  const l = LINES[ev];
  return l[Math.floor(Math.random() * l.length)];
}
