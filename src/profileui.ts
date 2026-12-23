import { ACHIEVEMENTS, levelOf, MAX_LEVEL, XP_PER_LEVEL, type Profile } from './profile';
import { modeInfo } from './modes';
import { MAPS } from './map';
import type { ModeId } from './settings';

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The level badge, XP bar and points shown at the top of the menu. */
export function paintBadge(el: HTMLElement, p: Profile) {
  const l = levelOf(p.xp);
  el.innerHTML = `<span class="lvl" title="Level">${l.level}</span><span class="xp"><small>Level ${l.level}${l.level >= MAX_LEVEL ? ' (max)' : `, ${l.into} of ${XP_PER_LEVEL} XP`}</small><i><b style="width:${(l.into / l.need) * 100}%"></b></i></span><span class="pts" title="Points: spend them on cases">${p.points.toLocaleString()} pts</span>`;
}

/** The Profile tab: totals, achievements and match history. */
export function paintProfile(host: HTMLElement, p: Profile) {
  const l = levelOf(p.xp);
  const got = ACHIEVEMENTS.filter((a) => p.achievements[a.id]).length;
  const kd = p.deaths ? (p.kills / p.deaths).toFixed(2) : p.kills ? String(p.kills) : '0';
  const winp = p.matches ? Math.round((p.wins / p.matches) * 100) : 0;
  const date = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' + new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  host.innerHTML = `
    <h2>Profile</h2>
    <div class="prof">
      <div class="bigbadge"><span>${l.level}</span><div><b>Level ${l.level}</b><i><b style="width:${(l.into / l.need) * 100}%"></b></i><small>${l.level >= MAX_LEVEL ? 'Top level reached' : `${XP_PER_LEVEL - l.into} XP to level ${l.level + 1}`}</small></div></div>
      <dl class="totals">
        <div><dt>Matches</dt><dd>${p.matches}</dd></div><div><dt>Wins</dt><dd>${p.wins} <small>${winp}%</small></dd></div>
        <div><dt>Kills</dt><dd>${p.kills}</dd></div><div><dt>K/D</dt><dd>${kd}</dd></div>
        <div><dt>Round MVPs</dt><dd>${p.mvps}</dd></div><div><dt>Cases opened</dt><dd>${p.opened ?? 0}</dd></div>
      </dl>
    </div>
    <h3 class="sect">Achievements <small>${got} of ${ACHIEVEMENTS.length}</small></h3>
    <div class="achs">${ACHIEVEMENTS.map((a) => `<div class="ach ${p.achievements[a.id] ? 'on' : ''}"><b>${esc(a.name)}</b><small>${esc(a.desc)}</small></div>`).join('')}</div>
    <h3 class="sect">Match history</h3>
    ${p.history.length ? `<table class="hist"><thead><tr><th>When</th><th>Mode</th><th>Map</th><th>Result</th><th>Score</th><th>K</th><th>A</th><th>D</th><th>ADR</th><th>HS%</th><th>MVP</th><th>XP</th></tr></thead><tbody>${p.history.map((h) => `<tr><td>${date(h.at)}</td><td>${esc(modeInfo(h.mode as ModeId).name)}</td><td>${esc(MAPS.find((m) => m.id === h.map)?.name ?? h.map)}</td><td class="${h.won ? 'w' : h.draw ? '' : 'l'}">${h.won ? 'Win' : h.draw ? 'Draw' : 'Loss'}</td><td>${esc(h.score)}</td><td>${h.k}</td><td>${h.a}</td><td>${h.d}</td><td>${h.adr}</td><td>${h.hs}</td><td>${h.mvps}</td><td>+${h.xp}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">No matches yet. Your last 40 show up here.</p>'}`;
}
