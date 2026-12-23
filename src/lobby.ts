import type { Team } from './agent';
import type { DifficultyId } from './bot';
import { MAPS } from './map';
import type { HalfCarry } from './match';
import { modeInfo } from './modes';
import { MP_MODES, MP_VERSION, type MpSetup, type NetSync, type RosterEntry } from './mp';
import { NetClient, NetHost, type Msg, PLAY_URL, canNet } from './net';
import { saveSettings, type ModeId, type Settings } from './settings';

/**
 * "Play with friends": host a room (you get a five-letter code), or join one with a code.
 * The host picks mode, map, team size and bot skill, moves people between teams and starts;
 * bots fill the empty slots. The room stays open between matches.
 */

interface LobbyPlayer { id: string; name: string; team: Team; aA: string; aD: string }
interface Cfg { mode: ModeId; map: string; teamSize: number; difficulty: DifficultyId }

export interface LobbyHooks {
  /** Load the map and start a match from this setup. */
  start(setup: MpSetup): void;
  /** The host changed the sides: carry on from this score with the new teams. */
  half(setup: MpSetup, carry: HalfCarry): void;
  /** The match ended under us (the host quit or vanished): back to the menu, with why. */
  endMatch(why: string): void;
  inMatch(): boolean;
}

const NAMES_A = ['Rook', 'Vega', 'Kilo', 'Juno', 'Mako', 'Tarn'];
const NAMES_D = ['Brask', 'Ozzy', 'Nyx', 'Dune', 'Hale', 'Quill', 'Rho'];
const DIFFS: [DifficultyId, string][] = [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard'], ['expert', 'Expert']];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const cleanName = (s: unknown) => String(s ?? '').replace(/[<>]/g, '').trim().slice(0, 16) || 'Player';
const mapsFor = (mode: ModeId) => MAPS.filter((m) => (mode === 'wingman' ? m.wingman : mode === 'classic' ? !m.wingman : true));
const teamCap = (c: Cfg) => modeInfo(c.mode).team ?? c.teamSize;

export class Lobby {
  private hostNet: NetHost | null = null;
  private clientNet: NetClient | null = null;
  private view: 'idle' | 'busy' | 'room' = 'idle';
  private players: LobbyPlayer[] = [];
  private cfg: Cfg;
  private code = '';
  private myId = 'host';
  private inMatch = false;
  private err = '';
  private note = '';
  /** The running match's sync, so in-game messages reach it. */
  sync: NetSync | null = null;

  constructor(private el: HTMLElement, private settings: Settings, private hooks: LobbyHooks) {
    const mode = MP_MODES.includes(settings.mode) ? settings.mode : 'classic';
    this.cfg = { mode, map: mapsFor(mode).some((m) => m.id === settings.map) ? settings.map : mapsFor(mode)[0].id, teamSize: Math.min(5, Math.max(1, settings.teamSize)), difficulty: settings.difficulty };
    this.render();
  }

  get role(): 'host' | 'client' | null { return this.hostNet ? 'host' : this.clientNet ? 'client' : null; }
  private get name() { return cleanName(localStorage.getItem('bp.name') || 'Player'); }

  // ------------------------------------------------------------------ host

  private async hostRoom() {
    this.view = 'busy'; this.err = ''; this.note = 'Opening a room...'; this.render();
    const net = new NetHost();
    try {
      this.code = await net.open();
    } catch (e) {
      this.view = 'idle'; this.note = ''; this.err = (e as Error).message; this.render();
      return;
    }
    this.hostNet = net;
    this.myId = 'host';
    this.players = [{ id: 'host', name: this.name, team: 'attack', aA: this.settings.agentA, aD: this.settings.agentD }];
    this.view = 'room'; this.note = '';
    net.onJoin = (id) => {
      // they must say hello (name, version) within 10 s
      setTimeout(() => { if (net.clients.has(id) && !this.players.some((p) => p.id === id) && !this.sync?.setup.roster.some((r) => r.peer === id)) net.kick(id); }, 10000);
    };
    net.onLeave = (id) => this.dropPeer(id);
    net.onMsg = (id, m) => this.hostMsg(id, m);
    this.render();
  }

  private dropPeer(id: string) {
    const p = this.players.find((x) => x.id === id);
    this.players = this.players.filter((x) => x.id !== id);
    this.sync?.left(id);
    if (p && !this.inMatch) this.note = `${p.name} left.`;
    this.pushLobby();
    this.render();
  }

  private hostMsg(id: string, m: Msg) {
    const net = this.hostNet!;
    switch (m.t) {
      case 'hello': {
        if (m.v !== MP_VERSION) { net.send(id, { t: 'reject', why: 'You and the host have different versions of the game. Both of you reload the page.' }); net.kick(id); return; }
        if (this.players.some((p) => p.id === id)) return;
        const name = this.uniqueName(cleanName(m.name));
        const aA = String(m.aA ?? ''), aD = String(m.aD ?? '');
        if (this.inMatch && this.sync) {
          const setup = this.sync.takeOver(id, name, aA, aD);
          if (!setup) { net.send(id, { t: 'reject', why: 'The match is full.' }); net.kick(id); return; }
          const r = setup.roster.find((x) => x.nid === setup.you)!;
          this.players.push({ id, name, team: r.team, aA, aD });
          net.send(id, { t: 'welcome', id, code: this.code });
          this.pushLobby();
          net.send(id, { t: 'start', setup: this.wire(setup) });
          this.render();
          return;
        }
        const team = this.openTeam();
        if (!team) { net.send(id, { t: 'reject', why: 'The room is full.' }); net.kick(id); return; }
        this.players.push({ id, name, team, aA, aD });
        net.send(id, { t: 'welcome', id, code: this.code });
        this.note = `${name} joined.`;
        this.pushLobby();
        this.render();
        return;
      }
      case 'team': {
        const p = this.players.find((x) => x.id === id);
        if (p && !this.inMatch) this.swap(p);
        return;
      }
      case 'bye': this.dropPeer(id); return;
      default: this.sync?.onMsg(id, m);
    }
  }

  private uniqueName(n: string) {
    let name = n, k = 2;
    while (this.players.some((p) => p.name === name)) name = `${n} ${k++}`;
    return name;
  }

  private count(t: Team) { return this.players.filter((p) => p.team === t).length; }
  private openTeam(): Team | null {
    const cap = teamCap(this.cfg);
    const a = this.count('attack'), d = this.count('defend');
    if (a >= cap && d >= cap) return null;
    if (a >= cap) return 'defend';
    if (d >= cap) return 'attack';
    return a <= d ? 'attack' : 'defend';
  }

  private swap(p: LobbyPlayer) {
    const to: Team = p.team === 'attack' ? 'defend' : 'attack';
    if (this.count(to) >= teamCap(this.cfg)) return;
    p.team = to;
    this.pushLobby();
    this.render();
  }

  private setCfg(c: Partial<Cfg>) {
    const next = { ...this.cfg, ...c };
    if (!mapsFor(next.mode).some((m) => m.id === next.map)) next.map = mapsFor(next.mode)[0].id;
    const cap = teamCap(next);
    if (this.players.length > cap * 2) { this.note = `Too many players for ${cap} vs ${cap}.`; this.render(); return; }
    this.cfg = next;
    // move people over if a team is now too big
    for (const t of ['attack', 'defend'] as Team[]) {
      const other: Team = t === 'attack' ? 'defend' : 'attack';
      while (this.count(t) > cap) { const p = [...this.players].reverse().find((x) => x.team === t && x.id !== 'host') ?? this.players.find((x) => x.team === t)!; p.team = other; }
    }
    this.settings.difficulty = next.difficulty;
    saveSettings(this.settings);
    this.pushLobby();
    this.render();
  }

  private pushLobby() {
    this.hostNet?.broadcast({ t: 'lobby', players: this.players.map((p) => ({ id: p.id, name: p.name, team: p.team })), cfg: this.cfg, inMatch: this.inMatch });
  }

  /** A setup without the connection objects, to send over the wire. */
  private wire(s: MpSetup) { return { role: 'client', you: s.you, roster: s.roster, mode: s.mode, map: s.map, difficulty: s.difficulty, epoch: s.epoch }; }

  private startMatch() {
    const net = this.hostNet;
    if (!net || this.inMatch) return;
    const cap = teamCap(this.cfg);
    const roster: RosterEntry[] = [];
    let nid = 1;
    const taken = new Set(this.players.map((p) => p.name));
    for (const t of ['attack', 'defend'] as Team[]) {
      const people = this.players.filter((p) => p.team === t);
      for (const p of people) roster.push({ nid: nid++, name: p.name, team: t, bot: false, peer: p.id === 'host' ? undefined : p.id, agent: t === 'attack' ? p.aA : p.aD });
      const pool = (t === 'attack' ? NAMES_A : NAMES_D).filter((n) => !taken.has(n));
      for (let i = people.length; i < cap; i++) roster.push({ nid: 100 + roster.length, name: pool[i - people.length] ?? `Bot ${i}`, team: t, bot: true });
    }
    const base = { roster, mode: this.cfg.mode, map: this.cfg.map, difficulty: this.cfg.difficulty };
    for (const r of roster) if (r.peer) net.send(r.peer, { t: 'start', setup: { ...base, role: 'client', you: r.nid } });
    this.inMatch = true;
    this.pushLobby();
    this.render();
    this.hooks.start({ ...base, role: 'host', you: roster.find((r) => !r.bot && !r.peer)!.nid, host: net });
  }

  /** Host, half time: the same people on the other sides. Tells every friend and returns our own setup. */
  nextHalf(sync: NetSync, carry: HalfCarry): MpSetup {
    const flip = (t: Team): Team => (t === 'attack' ? 'defend' : 'attack');
    for (const p of this.players) p.team = flip(p.team);
    const roster: RosterEntry[] = sync.setup.roster.map((r) => {
      const team = flip(r.team), who = r.bot ? undefined : this.players.find((p) => p.id === (r.peer ?? 'host'));
      return { ...r, team, agent: who && (team === 'attack' ? who.aA : who.aD) };
    });
    const setup: MpSetup = { ...sync.setup, roster, epoch: (sync.setup.epoch ?? 0) + 1 };
    const { events: _mine, ...rest } = carry; // achievements stay on each person's own machine
    for (const r of roster) if (r.peer) this.hostNet!.send(r.peer, { t: 'half', setup: this.wire({ ...setup, you: r.nid }), carry: rest });
    this.pushLobby();
    return setup;
  }

  // ------------------------------------------------------------------ friend

  private async joinRoom(code: string) {
    code = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{5}$/.test(code)) { this.err = 'Codes are five letters and numbers.'; this.render(); return; }
    this.view = 'busy'; this.err = ''; this.note = 'Connecting...'; this.render();
    const net = new NetClient();
    try {
      await net.join(code);
    } catch (e) {
      this.view = 'idle'; this.note = ''; this.err = (e as Error).message; this.render();
      return;
    }
    this.clientNet = net;
    this.code = code;
    net.onMsg = (m) => this.clientMsg(m);
    net.onClose = (why) => this.lost(why);
    net.send({ t: 'hello', v: MP_VERSION, name: this.name, aA: this.settings.agentA, aD: this.settings.agentD });
    this.note = 'Waiting for the host...';
    this.render();
  }

  private lost(why: string) {
    const wasIn = this.hooks.inMatch() && this.sync;
    this.clientNet = null;
    this.view = 'idle';
    this.err = why;
    this.inMatch = false;
    this.players = [];
    if (wasIn) this.hooks.endMatch(why);
    this.render();
  }

  private clientMsg(m: Msg) {
    switch (m.t) {
      case 'welcome': this.myId = String(m.id); this.view = 'room'; this.note = ''; this.render(); return;
      case 'lobby':
        this.players = (m.players as LobbyPlayer[]) ?? [];
        this.cfg = m.cfg as Cfg;
        this.inMatch = !!m.inMatch;
        this.view = 'room';
        this.render();
        return;
      case 'reject': this.err = String(m.why); return;
      case 'kicked': this.clientNet?.close(); this.lost(this.err || 'The host removed you from the room.'); return;
      case 'bye': this.clientNet?.close(); this.lost('The host closed the room.'); return;
      case 'start': {
        const s = m.setup as MpSetup;
        this.inMatch = true;
        this.render();
        this.hooks.start({ ...s, role: 'client', client: this.clientNet! });
        return;
      }
      case 'half': this.hooks.half({ ...(m.setup as MpSetup), role: 'client', client: this.clientNet! }, m.carry as HalfCarry); return;
      case 'ended':
        this.inMatch = false;
        if (this.hooks.inMatch()) this.hooks.endMatch('The host ended the match.');
        this.note = 'The host ended the match.';
        this.render();
        return;
      default: this.sync?.onMsg('', m);
    }
  }

  // ------------------------------------------------------------------ calls from the game

  /** The match screen closed (results done, or someone quit). */
  matchClosed(quit: boolean) {
    this.sync = null;
    if (this.hostNet) {
      this.inMatch = false;
      if (quit) this.hostNet.broadcast({ t: 'ended' });
      // anyone who joined during the match and left again is gone; keep the rest
      this.players = this.players.filter((p) => p.id === 'host' || this.hostNet!.clients.has(p.id));
      this.pushLobby();
    } else if (this.clientNet && quit) {
      // a friend quitting mid-match leaves the room (enter the code again to rejoin)
      this.leave();
      this.err = 'You left the match. Enter the code again to rejoin.';
    }
    this.render();
  }

  leave() {
    if (this.hostNet) { this.hostNet.onMsg = () => {}; this.hostNet.onLeave = () => {}; this.hostNet.close(); }
    if (this.clientNet) { this.clientNet.onMsg = () => {}; this.clientNet.onClose = () => {}; this.clientNet.close(); }
    this.hostNet = null;
    this.clientNet = null;
    this.players = [];
    this.inMatch = false;
    this.view = 'idle';
    this.note = '';
    this.render();
  }

  // ------------------------------------------------------------------ screen

  render() {
    const el = this.el;
    const head = `<h2>Play with friends</h2><p class="lead">Host a room and send your friends the code. Bots fill the empty slots. It's free: your browsers connect straight to each other.</p>`;
    if (this.view !== 'room') {
      el.innerHTML = `${head}
        <div class="mp-idle">
          ${canNet() ? '' : `<p class="mp-err">Multiplayer can't connect from inside Claude. You and your friends open the game here instead: <a href="${PLAY_URL}" target="_blank" rel="noopener">${PLAY_URL.replace('https://', '')}</a></p>`}
          <label class="mp-fld"><span>Your name</span><input id="mpName" maxlength="16" autocomplete="nickname" value="${esc(localStorage.getItem('bp.name') ?? '')}" placeholder="Player"></label>
          <div class="mp-act">
            <div><button id="mpHost" ${this.view === 'busy' ? 'disabled' : ''}>Host a room</button><small>You run the match. Keep this tab open.</small></div>
            <div class="mp-join"><input id="mpCode" maxlength="5" placeholder="CODE" autocomplete="off" spellcheck="false" aria-label="Room code" value="${esc(inviteCode())}"><button id="mpJoin" class="ghost" ${this.view === 'busy' ? 'disabled' : ''}>Join</button></div>
          </div>
          <p class="mp-note" role="status">${esc(this.note)}</p>
          <p class="mp-err" role="alert">${esc(this.err)}</p>
          <p class="mp-small">Modes: Classic, Wingman, Deathmatch. Up to 5 vs 5. Works on the GitHub Pages link; the Claude preview blocks the connection.</p>
        </div>`;
      const name = el.querySelector<HTMLInputElement>('#mpName')!;
      name.addEventListener('input', () => localStorage.setItem('bp.name', name.value));
      el.querySelector('#mpHost')!.addEventListener('click', () => this.hostRoom());
      const code = el.querySelector<HTMLInputElement>('#mpCode')!;
      code.addEventListener('input', () => { code.value = code.value.toUpperCase(); });
      code.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.joinRoom(code.value); });
      el.querySelector('#mpJoin')!.addEventListener('click', () => this.joinRoom(code.value));
      return;
    }
    const host = this.role === 'host';
    const cap = teamCap(this.cfg);
    const col = (t: Team) => {
      const people = this.players.filter((p) => p.team === t);
      const rows = people.map((p) => {
        const me = p.id === this.myId;
        const tags = `${p.id === 'host' ? '<i>host</i>' : ''}${me ? '<i>you</i>' : ''}`;
        const acts = host && !this.inMatch
          ? `<button class="segbtn" data-swap="${esc(p.id)}">Swap</button>${p.id !== 'host' ? `<button class="segbtn" data-kick="${esc(p.id)}">Remove</button>` : ''}`
          : me && !this.inMatch ? `<button class="segbtn" data-self="1">Switch team</button>` : '';
        return `<li><b>${esc(p.name)}</b>${tags}<span>${acts}</span></li>`;
      });
      for (let i = people.length; i < cap; i++) rows.push('<li class="bot"><b>Bot</b></li>');
      return `<div class="mp-team ${t === 'attack' ? 'a' : 'd'}"><h3>${t === 'attack' ? 'Breach' : 'Hold'} <small>${people.length} of ${cap}</small></h3><ul>${rows.join('')}</ul></div>`;
    };
    const seg = (name: string, opts: [string, string][], val: string, off = false) =>
      `<div class="seg">${opts.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}" ${v === val ? 'checked' : ''} ${!host || this.inMatch || off ? 'disabled' : ''}/><span>${l}</span></label>`).join('')}</div>`;
    const fixed = !!modeInfo(this.cfg.mode).team;
    el.innerHTML = `${head}
      <div class="mp-code"><span>Room code</span><b id="mpCodeV">${esc(this.code)}</b><button class="ghost" id="mpCopy">Copy invite link</button>${this.inMatch ? '<em>Match in progress</em>' : ''}</div>
      <div class="mp-teams">${col('attack')}${col('defend')}</div>
      <div class="opts mp-opts">
        <fieldset><legend>Mode</legend>${seg('mpMode', MP_MODES.map((m) => [m, modeInfo(m).name]), this.cfg.mode)}</fieldset>
        <fieldset><legend>Map</legend>${seg('mpMap', mapsFor(this.cfg.mode).map((m) => [m.id, m.name]), this.cfg.map)}</fieldset>
        <fieldset><legend>Team size</legend>${seg('mpSize', fixed ? [[String(cap), `${cap} vs ${cap}`]] : [1, 2, 3, 4, 5].map((n) => [String(n), `${n}v${n}`]), String(cap), fixed)}</fieldset>
        <fieldset><legend>Bot skill</legend>${seg('mpDiff', DIFFS, this.cfg.difficulty)}</fieldset>
      </div>
      <p class="mp-err" role="alert">${esc(this.err)}</p>
      <div class="go"><p role="status">${esc(this.note || (host ? (this.inMatch ? 'Friends who join now take over a bot.' : 'Send your friends the invite link (or the code), then start.') : this.inMatch ? 'Match in progress.' : 'Waiting for the host to start.'))}</p>
        <button class="ghost" id="mpLeave">${host ? 'Close room' : 'Leave'}</button>${host ? `<button id="mpStart" ${this.inMatch ? 'disabled' : ''}>Start match</button>` : ''}</div>`;
    el.querySelector('#mpCopy')!.addEventListener('click', (e) => {
      // a link opens the right page with the code filled in, so friends can't end up on the Claude preview
      const btn = e.currentTarget as HTMLButtonElement;
      navigator.clipboard?.writeText(`${PLAY_URL}?join=${this.code}`).then(() => { btn.textContent = 'Link copied'; }).catch(() => { btn.textContent = this.code; });
    });
    el.querySelector('#mpLeave')!.addEventListener('click', () => { if (this.hooks.inMatch()) return; this.leave(); });
    el.querySelector('#mpStart')?.addEventListener('click', () => this.startMatch());
    el.querySelectorAll<HTMLButtonElement>('[data-swap]').forEach((b) => b.addEventListener('click', () => { const p = this.players.find((x) => x.id === b.dataset.swap); if (p) this.swap(p); }));
    el.querySelectorAll<HTMLButtonElement>('[data-kick]').forEach((b) => b.addEventListener('click', () => { const id = b.dataset.kick!; this.hostNet?.send(id, { t: 'reject', why: 'The host removed you from the room.' }); this.hostNet?.kick(id); this.dropPeer(id); }));
    el.querySelector('[data-self]')?.addEventListener('click', () => this.clientNet?.send({ t: 'team' }));
    const radio = (name: string, f: (v: string) => void) => el.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`).forEach((i) => i.addEventListener('change', () => f(i.value)));
    radio('mpMode', (v) => this.setCfg({ mode: v as ModeId }));
    radio('mpMap', (v) => this.setCfg({ map: v }));
    radio('mpSize', (v) => this.setCfg({ teamSize: Number(v) }));
    radio('mpDiff', (v) => this.setCfg({ difficulty: v as DifficultyId }));
  }
}

/** A room code from an invite link (?join=CODE), if the page was opened from one. */
export function inviteCode(): string {
  const c = (new URLSearchParams(location.search).get('join') ?? '').trim().toUpperCase();
  return /^[A-Z0-9]{5}$/.test(c) ? c : '';
}
