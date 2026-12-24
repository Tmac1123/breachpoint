/**
 * Who gets the tutorial, and how far they are. Kept in this browser: it runs once, for people who
 * have never played, and a reload picks up at the same step.
 */
const KEY = 'breachpoint.tutorial.v1';

export interface Progress { done: boolean; part: 'menu' | 'field'; step: number }

/** Can this browser remember anything at all? (Private windows and embedded pages sometimes can't.) */
export const canRemember = (() => {
  try { localStorage.setItem(KEY + '.t', '1'); localStorage.removeItem(KEY + '.t'); return true; } catch { return false; }
})();

export function saveProgress(p: Progress) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* nothing to be done */ }
}

/** `played`: signs of an earlier visit, from before there was a tutorial. */
export function loadProgress(played: boolean): Progress {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || 'null') as Progress | null;
    if (p && typeof p.done === 'boolean') return { done: p.done, part: p.part === 'field' ? 'field' : 'menu', step: Number(p.step) || 0 };
  } catch { /* start over */ }
  return { done: played, part: 'menu', step: 0 };
}
