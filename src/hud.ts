import { paintCrosshair } from './crosshair';
import { KillFx } from './killfx';
import type { Settings } from './settings';
import { Agent } from './agent';
import { canBuy, CATS, ITEM, itemName, type ItemCat, type ItemId, KILL_REWARD, NADE_MAX, NADE_NAME, type NadeId, NADES, owns, price, refundable, shelf } from './economy';
import type { TeamLoadout } from './loadout';
import { GUNS, type GunId } from './weapons';
import { itemThumbs } from './thumbs';

const NADE_SHORT: Record<NadeId, string> = { flash: 'Flash', smoke: 'Smoke', he: 'HE', molotov: 'Fire', decoy: 'Decoy' };
import { CURRENT, floorAt, MAP, SITES, SPAWNS } from './map';
import { Box } from './physics';

// HUD writes only when a value changes: rewriting the same text, width or markup every frame
// still invalidates styles and layout for the whole page, every frame
const lastW = new WeakMap<HTMLElement, Map<string, string>>();
function changed(el: HTMLElement, k: string, v: string) {
  let m = lastW.get(el);
  if (!m) lastW.set(el, (m = new Map()));
  if (m.get(k) === v) return false;
  m.set(k, v);
  return true;
}
const txt = (el: HTMLElement, v: string) => { if (changed(el, 't', v)) el.textContent = v; };
const html = (el: HTMLElement, v: string) => { if (changed(el, 'h', v)) el.innerHTML = v; };
const css = (el: HTMLElement, prop: 'width' | 'display' | 'opacity', v: string) => { if (changed(el, prop, v)) el.style[prop] = v; };
const cls = (el: HTMLElement, v: string) => { if (changed(el, 'c', v)) el.className = v; };

const $ = (id: string) => document.getElementById(id)!;

const svgUrl = (vb: string, body: string) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" fill="#f4efe6">${body}</svg>`);
const ICON = {
  knife: svgUrl('0 0 120 40', '<path d="M4 22c18-9 46-14 70-13l6 3v7l-6 2C52 21 26 24 4 22z"/><rect x="80" y="12" width="6" height="12" rx="1"/><rect x="86" y="14" width="30" height="8" rx="3"/>'),
  charge: svgUrl('0 0 60 40', '<rect x="4" y="10" width="52" height="24" rx="3"/><rect x="10" y="4" width="14" height="8" rx="1"/><rect x="38" y="15" width="12" height="7" rx="1" fill="#d8453a"/>'),
  headshot: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="9" r="6.5" fill="none" stroke="#f2f2f2" stroke-width="2"/><circle cx="10" cy="9" r="2"/><path d="M10 0v4M10 14v6M0 9h4M16 9h4" stroke="#f2f2f2" stroke-width="2"/></svg>',
  // kill feed extras (our own simple marks)
  blind: '<svg viewBox="0 0 24 20" aria-hidden="true"><path d="M2 10c3-5 7-7 10-7s7 2 10 7c-3 5-7 7-10 7S5 15 2 10z" fill="none" stroke="#ffe680" stroke-width="2"/><circle cx="12" cy="10" r="3" fill="#ffe680"/><path d="M3 2l18 16" stroke="#ffe680" stroke-width="2.2"/></svg>',
  smoke: '<svg viewBox="0 0 24 20" aria-hidden="true"><path d="M6 16a4 4 0 0 1 0-8 5 5 0 0 1 9-2 4 4 0 0 1 4 4 3 3 0 0 1-1 6z" fill="#cfd6dc"/></svg>',
  wall: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 2h5v16H8z" fill="none" stroke="#f2f2f2" stroke-width="1.8"/><path d="M1 10h5M15 10h2" stroke="#f2f2f2" stroke-width="2"/><path d="M15 6.5l4 3.5-4 3.5z" fill="#f2f2f2"/></svg>',
  noscope: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7" fill="none" stroke="#f2f2f2" stroke-width="2"/><path d="M10 3v14M3 10h14" stroke="#f2f2f2" stroke-width="1.4"/><path d="M2 2l16 16" stroke="#ff7a6a" stroke-width="2.4"/></svg>',
  air: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2l6 7h-4v5H8V9H4z" fill="#9fe2ff"/><path d="M5 18h10" stroke="#9fe2ff" stroke-width="2"/></svg>',
  flashAssist: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M11 1L4 11h5l-1 8 8-11h-5z" fill="#ffe680"/></svg>',
};
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** An element under #hud, made on first use. */
function hudEl(id: string, tag = 'div') {
  let e = document.getElementById(id);
  if (!e) { e = document.createElement(tag); e.id = id; document.getElementById('hud')!.append(e); }
  return e;
}
export interface DamageReport { killer: string | null; team: string | null; weapon: string; hp: number; rows: { name: string; team: string; given: number; givenHits: number; taken: number; takenHits: number }[] }
export interface BoardInfo { mode: string; rounds: number; score: { attack: number; defend: number }; map: string; /** Replaces the heading (half time). */ title?: string }
/** Kill-feed picture for a weapon's display name. */
function weaponIcon(name: string): string | undefined {
  if (name === 'Knife') return ICON.knife;
  const pics = itemThumbs();
  for (const id of Object.keys(GUNS) as GunId[]) if (GUNS[id].name === name) return pics[id];
  for (const n of NADES) if (NADE_NAME[n] === name) return pics[n];
  return undefined;
}

/** Buy-menu footer: what the item does and, for guns, how it compares. */
function itemInfo(a: Agent, id: ItemId) {
  const back = refundable(a, id), tip = back ? `<small>Right click to sell back for $${back.paid}</small>` : '';
  const head = `<p><b>${itemName(a, id)}</b>${ITEM[id].desc}${tip}</p>`;
  if (!(id in GUNS)) return head;
  const g = GUNS[id as GunId];
  if (g.cls === 'taser') return head;
  const bar = (label: string, k: number, text: string) => `<div><span>${label}</span><i><b style="width:${Math.round(Math.max(4, Math.min(100, k * 100)))}%"></b></i><em>${text}</em></div>`;
  const dmg = g.damage * (g.pellets ?? 1), rpm = Math.round(60 / g.interval), kill = g.reward ?? KILL_REWARD[g.cls];
  return `${head}<div class="stats">${bar('Damage', dmg / 120, g.pellets ? `${g.pellets} x ${g.damage}` : String(g.damage))}${bar('Fire rate', rpm / 860, `${rpm}/min`)}${bar('Armor', g.armorPen, `${Math.round(g.armorPen * 100)}%`)}${bar('Range', (g.rangeMod - 0.4) / 0.59, `${Math.round(g.rangeMod * 100)}%`)}${bar('Speed', ((g.speed ?? 1) - 0.5) / 0.5, `${Math.round((g.speed ?? 1) * 250)}`)}<div><span>Magazine</span><em>${g.mag} / ${g.reserve}</em></div><div><span>Kill reward</span><em>$${kill}</em></div></div>`;
}

export class Hud {
  private health = $('hp');
  private ammo = $('ammo');
  private reserve = $('reserve');
  private wname = $('wname');
  private timer = $('timer');
  private sA = $('scoreA');
  private sD = $('scoreD');
  private aliveA = $('aliveA');
  private aliveD = $('aliveD');
  private feed = $('feed');
  private center = $('center');
  private sub = $('sub');
  private cross = $('cross') as HTMLCanvasElement;
  private st: Settings | null = null;
  private xKey = '';
  private hitm = $('hitm');
  private dmg = $('dmg');
  private fps = $('fps');
  private board = $('board');
  private spec = $('spec');
  private radar = $('radar') as HTMLCanvasElement;
  private rctx = this.radar.getContext('2d')!;
  private mapImg: HTMLCanvasElement;
  private hitT = 0;
  private killFx = new KillFx(this.cross, $('killx') as HTMLCanvasElement);
  private dmgT = 0;
  private fpsAcc = 0;
  private fpsN = 0;
  private scale = 3; // radar px per meter

  constructor(boxes: Box[]) {
    // pre-render the map once for the radar
    const c = document.createElement('canvas');
    const W = (MAP.maxX - MAP.minX) * this.scale, H = (MAP.maxZ - MAP.minZ) * this.scale;
    c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    // CS-style radar: open ground pale, buildings and walls dark, with a soft edge between
    g.fillStyle = 'rgba(150,148,138,0.82)';
    g.fillRect(0, 0, W, H);
    const rect = (b: Box, grow: number) => g.fillRect((b.min.x - MAP.minX) * this.scale - grow, (b.min.z - MAP.minZ) * this.scale - grow, (b.max.x - b.min.x) * this.scale + grow * 2, (b.max.z - b.min.z) * this.scale + grow * 2);
    const t = CURRENT.terrain;
    if (t) for (const [list, c] of [[t.low, 'rgba(112,116,112,0.9)'], [t.wet, 'rgba(66,104,112,0.92)'], [t.stairs, 'rgba(190,186,170,0.9)']] as const) {
      g.fillStyle = c;
      for (const r of list) g.fillRect((r.x0 - MAP.minX) * this.scale, (r.z0 - MAP.minZ) * this.scale, (r.x1 - r.x0) * this.scale, (r.z1 - r.z0) * this.scale);
    }
    // heights above the ground each block stands on; what hangs overhead isn't in the way
    const foot = (b: Box) => floorAt((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2), top = (b: Box) => b.max.y - foot(b);
    const solid = boxes.filter((b) => !b.stair && top(b) > 0.01 && b.min.y - foot(b) <= 1);
    g.fillStyle = 'rgba(20,22,24,0.55)';
    for (const b of solid) if (top(b) > 1.6) rect(b, 1.5);
    for (const b of solid) {
      // low cover (crates, walls under head height) reads lighter than buildings
      g.fillStyle = top(b) > 1.6 ? 'rgba(14,16,18,0.92)' : 'rgba(70,70,66,0.9)';
      rect(b, 0);
    }
    this.mapImg = c;
  }

  show(on: boolean) { $('hud').style.display = on ? 'block' : 'none'; }

  setStats(a: Agent) {
    const w = a.weapon;
    txt(this.health, String(Math.max(0, Math.ceil(a.health))));
    this.health.parentElement!.classList.toggle('low', a.health <= 30);
    txt(this.ammo, String(w.ammo));
    const box = $('ammobox');
    box.classList.toggle('reloading', w.reloading > 0);
    box.classList.toggle('lowammo', w.ammo <= Math.ceil(w.def.mag * 0.25));
    if (w.reloading > 0) css($('rlb'), 'width', `${((1 - w.reloading / w.def.reloadTime) * 100).toFixed(1)}%`);
    txt(this.reserve, String(w.reserve));
    txt(this.wname, w.def.name);
  }

  setRound(time: number, scoreA: number, scoreD: number, agents: Agent[], planted = false) {
    const t = Math.max(0, Math.ceil(time));
    txt(this.timer, Number.isFinite(time) ? `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}` : '\u221e');
    this.timer.classList.toggle('low', t <= 10 && !planted);
    this.timer.classList.toggle('planted', planted);
    txt(this.sA, String(scoreA));
    txt(this.sD, String(scoreD));
    const dots = (team: string) => agents.filter((a) => a.team === team).map((a) => `<i class="${a.alive ? '' : 'dead'}${a.isPlayer ? ' me' : ''}" title="${esc(a.name)}">${AVATAR}<b style="width:${Math.round(Math.max(0, Math.min(100, a.health)))}%"></b></i>`).join('');
    html(this.aliveA, dots('attack'));
    html(this.aliveD, dots('defend'));
  }

  private slotKey = '';
  private slotT = 0;
  private lastMoney = -1;
  private noticeT = 0;
  /** Money (yours), armor and weapon slots (whoever you're watching). */
  setLoadout(me: Agent, a: Agent) {
    if (me.money !== this.lastMoney) {
      const diff = this.lastMoney < 0 ? 0 : me.money - this.lastMoney;
      $('money').innerHTML = `$${me.money}${diff > 0 ? `<small>+$${diff}</small>` : ''}`;
      this.lastMoney = me.money;
    }
    txt($('ap'), String(Math.ceil(a.armor)));
    css($('hpm'), 'width', `${Math.round(Math.max(0, a.health))}%`);
    css($('apm'), 'width', `${Math.round(a.armor)}%`);
    txt($('slot1n'), a.weapons.rifle.def.name);
    txt($('slot2n'), a.weapons.pistol.def.name);
    const pics = itemThumbs();
    const pic = (id: string, src: string | undefined) => { const im = $(id).querySelector('img'); if (im && src && im.getAttribute('src') !== src) im.setAttribute('src', src); };
    pic('slot1', pics[a.weapons.rifle.def.gun]);
    pic('slot2', pics[a.weapons.pistol.def.gun]);
    const taser = a.hasTaser && a.hand === 'gun' && a.current === 'taser';
    txt($('slot3n'), taser ? GUNS.taser.name : a.hasTaser ? 'Knife, taser' : 'Knife');
    pic('slot3', taser ? pics.taser : ICON.knife);
    pic('slot5', ICON.charge);
    // like CS: the weapon list shows when it changes, then fades back
    const slotKey = `${a.current}|${a.hand}|${a.nadeSel}|${a.hasRifle}|${a.hasTaser}|${a.weapons.rifle.def.gun}|${a.weapons.pistol.def.gun}|${NADES.map((n) => a.nades[n]).join()}|${a.carrying}`;
    if (slotKey !== this.slotKey) { this.slotKey = slotKey; this.slotT = 2.5; $('slots').classList.remove('idle'); }
    cls($('slot5'), a.carrying ? '' : 'gone');
    cls($('slot1'), a.hasRifle ? (a.current === 'rifle' && a.hand === 'gun' ? 'on' : '') : 'gone');
    cls($('slot2'), a.current === 'pistol' && a.hand === 'gun' ? 'on' : '');
    cls($('slot3'), a.hand === 'knife' || taser ? 'on' : '');
    const nades = NADES.filter((n) => a.nades[n] > 0);
    cls($('slot4'), nades.length ? (a.hand === 'nade' ? 'on' : '') : 'gone');
    html($('slot4n'), nades.map((n) => `<b class="${a.hand === 'nade' && a.nadeSel === n ? 'sel' : ''}">${NADE_SHORT[n]}${a.nades[n] > 1 ? '×' + a.nades[n] : ''}</b>`).join(' '));
    css($('kit'), 'display', a.kit ? '' : 'none');
  }

  notice(text: string) {
    const n = $('notice');
    n.textContent = text;
    n.style.opacity = '1';
    this.noticeT = 3;
  }

  progress(label: string | null, frac: number) {
    css($('prog'), 'display', label ? 'block' : 'none');
    if (label) { txt($('progl'), label); css($('progb'), 'width', `${Math.min(100, frac * 100).toFixed(1)}%`); }
  }

  hint(text: string) {
    const h = $('hintline');
    css(h, 'display', text ? 'block' : 'none');
    txt(h, text);
  }

  private buyKey = '';
  private buyHover: ItemId | null = null;
  private cards: { c: HTMLElement; r: DOMRect }[] = [];
  private cardSize = '';
  /**
   * The buy menu: one column per category, a picture card per item. Mouse moves a cursor
   * (the pointer stays locked) and clicks buy; digits pick a column, then an item.
   */
  buyMenu(a: Agent | null, lo?: TeamLoadout, cat: ItemCat | null = null, cur: { x: number; y: number } | null = null, timeLeft = 0) {
    const el = $('buy'), cursor = $('bcur');
    if (!a) {
      if (this.buyKey) { el.style.display = 'none'; css(cursor, 'display', 'none'); this.buyKey = ''; this.buyHover = null; this.cards = []; }
      return;
    }
    const key = `${cat}|${a.money}|${a.hasRifle}|${a.weapons.rifle.def.gun}|${a.weapons.pistol.def.gun}|${a.armor}|${a.helmet}|${a.kit}|${a.hasTaser}|${a.receipts.map((r) => r.id).join()}|${NADES.map((n) => a.nades[n]).join()}`;
    const fresh = key !== this.buyKey;
    if (fresh) {
      this.buyKey = key;
      this.buyHover = null;
      el.style.display = 'flex';
      const pics = itemThumbs();
      const cols = CATS.map((c, ci) => {
        const cards = shelf(a, c.id, lo).map((id, i) => {
          const own = owns(a, id), ok = canBuy(a, id), back = refundable(a, id);
          const nade = (NADES as string[]).includes(id) && a.nades[id as NadeId] ? `<em>${a.nades[id as NadeId]}/${NADE_MAX[id as NadeId]}</em>` : '';
          const pic = pics[id] ? `<img src="${pics[id]}" alt="">` : '';
          return `<div class="card${own ? ' owned' : ok ? '' : ' poor'}${back ? ' back' : ''}" data-id="${id}"><kbd>${i + 1}</kbd>${pic}<span class="nm">${itemName(a, id)}${nade}</span><span class="pr">${own ? (back ? 'Bought' : (NADES as string[]).includes(id) && !a.nades[id as NadeId] ? 'Full' : 'Owned') : '$' + price(a, id)}</span></div>`;
        }).join('');
        return `<section class="${cat === c.id ? 'sel' : ''}"><h4><kbd>${ci + 1}</kbd>${c.name}</h4>${cards}</section>`;
      }).join('');
      el.innerHTML = `<header><h3>Buy</h3><span class="cash">$${a.money.toLocaleString('en-US')}</span><span class="bt" id="buyt"></span><span class="cl"><kbd>B</kbd> Close</span></header><div class="cols${cat ? ' picking' : ''}">${cols}</div><footer id="buyinfo"></footer>`;
    }
    txt($('buyt'), `Buy time ${Math.max(0, Math.ceil(timeLeft))} s`);
    if (cur) {
      css(cursor, 'display', 'block');
      cursor.style.transform = `translate(${cur.x}px,${cur.y}px)`;
      // the HUD ignores real pointer events, so hit-test the cards by their boxes, measured once
      // per menu layout (measuring every frame forced a full page layout every frame)
      const size = `${innerWidth}x${innerHeight}`;
      if (fresh || this.cardSize !== size) {
        this.cardSize = size;
        this.cards = [...el.querySelectorAll<HTMLElement>('.card')].map((c) => ({ c, r: c.getBoundingClientRect() }));
      }
      let hit: HTMLElement | null = null;
      for (const { c, r } of this.cards) {
        if (cur.x >= r.left && cur.x <= r.right && cur.y >= r.top && cur.y <= r.bottom) { hit = c; break; }
      }
      const id = (hit?.dataset.id ?? null) as ItemId | null;
      if (fresh || id !== this.buyHover) {
        el.querySelector('.card.hov')?.classList.remove('hov');
        hit?.classList.add('hov');
        this.buyHover = id;
        $('buyinfo').innerHTML = id ? itemInfo(a, id) : `<p>${cat ? 'Press a number to buy from this column. Backspace goes back.' : 'Click to buy, right click something you just bought to sell it back. Keys: column number, then item number.'}</p>`;
      }
    }
  }
  /** The item under the buy cursor, if any. */
  get buyHovered() { return this.buyHover; }

  /** Buy-zone badge under the money: shows while you can shop. */
  private zoneNow = '';
  buyZone(secondsLeft: number | null) {
    const t = secondsLeft === null ? '' : String(Math.ceil(secondsLeft));
    if (t === this.zoneNow) return;
    this.zoneNow = t;
    const el = $('buyzone');
    el.style.display = t ? 'flex' : 'none';
    if (t) el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h3l2.4 10.2a1 1 0 0 0 1 .8h8.2a1 1 0 0 0 1-.8L20.5 8H7.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="10" cy="19" r="1.6"/><circle cx="17" cy="19" r="1.6"/></svg><span><kbd>B</kbd> Buy</span><b>${t}s</b>`;
  }

  private blindNow = -1;
  /** Flashbang: solid white, fading out over the last 1.2 s. */
  blind(t: number) {
    const o = Math.min(1, t / 1.2);
    if (Math.abs(o - this.blindNow) < 0.005) return;
    this.blindNow = o;
    $('flashov').style.opacity = o.toFixed(3);
  }

  private smokeNow = -1;
  /** Standing inside smoke greys out the view. */
  smoke(k: number) {
    if (Math.abs(k - this.smokeNow) < 0.01) return;
    this.smokeNow = k;
    $('smokeov').style.opacity = (k * 0.94).toFixed(3);
  }

  private scopedNow = false;
  /** `light` is a rifle's sight: a thin ring and a dot instead of the sniper's black tube. */
  scope(on: boolean, light = false) {
    if (on === this.scopedNow) return;
    $('scope').classList.toggle('light', light);
    this.scopedNow = on;
    $('scope').classList.toggle('on', on);
    $('hud').classList.toggle('scoped', on);
  }

  private gapNow = 0;
  /** Dynamic crosshair: opens with spread, eases back smoothly. Offsets move it with recoil. */
  crosshair(gap: number, dt = 1 / 60, offX = 0, offY = 0) {
    const k = gap > this.gapNow ? 1 : Math.min(1, dt * 12); // open instantly, close smoothly
    this.gapNow += (gap - this.gapNow) * k;
    if (!this.st) return;
    if (this.killFx.step(dt, this.st)) this.xKey = '';
    const dyn = this.st.xStyle === 'dynamic' || this.st.xStyle === 'circle';
    const key = `${dyn ? this.gapNow.toFixed(1) : 0}|${offX.toFixed(1)}|${offY.toFixed(1)}|${innerHeight}`;
    if (key === this.xKey) return;
    this.xKey = key;
    paintCrosshair(this.cross, this.st, this.gapNow, offX, offY, innerHeight, this.killFx.tint);
  }

  /** Crosshair, HUD size and colour, radar and fps counter from the settings. */
  applySettings(st: Settings) {
    this.st = st;
    this.xKey = '';
    paintCrosshair(this.cross, st, this.gapNow);
    const h = $('hud');
    h.style.setProperty('--hs', String(st.hudScale));
    h.style.setProperty('--hudc', st.hudColor);
    h.style.setProperty('--sniperw', `${st.xSniperWidth}px`);
    this.fps.style.display = st.showFps ? '' : 'none';
    this.scale = 3 * st.radarZoom;
    this.radarRotate = st.radarRotate;
  }
  private radarRotate = true;

  /** Centre message; a team colour turns it into the round-end banner. */
  message(text: string, sub = '', team: 'attack' | 'defend' | null = null) {
    this.center.textContent = text;
    this.sub.textContent = sub;
    $('banner').className = team ?? '';
  }

  hit(head: boolean, kill: boolean) {
    if (kill && this.st?.killFx !== 'off') return; // killPop draws this one
    this.hitT = 0.15;
    this.hitm.className = kill ? 'kill' : head ? 'head' : '';
    this.hitm.style.opacity = '1';
  }

  /** You got a kill. */
  killPop(head: boolean) {
    if (this.st?.killFx === 'off') return;
    this.hitT = 0;
    this.hitm.style.opacity = '0';
    this.killFx.fire(head);
  }

  private dirT = 0;
  /** Red screen edge, plus an arc pointing at the shooter (angle in radians, 0 = ahead, + = right). */
  hurt(fromAngle?: number) {
    this.dmgT = 0.35;
    this.dmg.style.opacity = '1';
    if (fromAngle !== undefined) {
      const d = $('dmgdir');
      d.style.setProperty('--a', `${(fromAngle * 180) / Math.PI}deg`);
      d.style.opacity = '1';
      this.dirT = 1.2;
    }
  }

  kill(killer: Agent, victim: Agent, weapon: string, f: { head: boolean; blind: boolean; smoke: boolean; noscope: boolean; air: boolean; wall: boolean; assister: Agent | null; flashAssist: boolean }) {
    const row = document.createElement('div');
    const name = (a: Agent) => { const e = document.createElement('span'); e.className = a.team; e.textContent = a.isPlayer ? 'You' : a.name; return e; };
    const mark = (svg: string, title: string) => { const h = document.createElement('span'); h.className = 'mk'; h.innerHTML = svg; h.title = title; return h; };
    // the weapon as a silhouette, like CS; fall back to its name
    const src = weaponIcon(weapon);
    let w: HTMLElement;
    if (src) { const im = document.createElement('img'); im.src = src; im.alt = weapon; w = im; }
    else { w = document.createElement('span'); w.className = 'w'; w.textContent = weapon; }
    const parts: Node[] = [];
    if (killer === victim) parts.push(w, name(victim));
    else {
      if (f.blind) parts.push(mark(ICON.blind, 'Killer was flashed'));
      parts.push(name(killer));
      if (f.assister) {
        const plus = document.createElement('i'); plus.textContent = '+';
        parts.push(plus);
        if (f.flashAssist) parts.push(mark(ICON.flashAssist, 'Flash assist'));
        parts.push(name(f.assister));
      }
      parts.push(w);
      if (f.noscope) parts.push(mark(ICON.noscope, 'No scope'));
      if (f.air) parts.push(mark(ICON.air, 'In the air'));
      if (f.smoke) parts.push(mark(ICON.smoke, 'Through smoke'));
      if (f.wall) parts.push(mark(ICON.wall, 'Through a wall'));
      if (f.head) parts.push(mark(ICON.headshot, 'Headshot'));
      parts.push(name(victim));
    }
    row.append(...parts);
    if (killer.isPlayer || victim.isPlayer || f.assister?.isPlayer) row.classList.add('mine');
    if (victim.isPlayer) row.classList.add('died');
    this.feed.prepend(row);
    while (this.feed.children.length > 6) this.feed.lastChild!.remove();
    setTimeout(() => row.remove(), 7000);
  }

  clearFeed() { this.feed.innerHTML = ''; }

  spectate(name: string | null) {
    css(this.spec, 'display', name ? 'block' : 'none');
    if (name) txt(this.spec, `Spectating ${name} · click to switch`);
  }

  private boardT = 0;
  scoreboard(on: boolean, agents: Agent[], info: BoardInfo) {
    css(this.board, 'display', on ? 'block' : 'none');
    if (!on) { this.boardT = 0; return; }
    const now = performance.now();
    if (now - this.boardT < 250) return; // a few refreshes a second is plenty
    this.boardT = now;
    const me = agents.find((a) => a.isPlayer)!;
    const respawn = info.mode === 'deathmatch' || info.mode === 'armsrace';
    const extra = info.mode === 'deathmatch' ? 'Score' : info.mode === 'armsrace' ? 'Level' : 'MVP';
    const cell = (a: Agent) => info.mode === 'deathmatch' ? String(a.score) : info.mode === 'armsrace' ? String(a.level + 1) : a.mvps ? `<span class="star">\u2605</span>${a.mvps > 1 ? a.mvps : ''}` : '';
    const rows = (team: string) => agents
      .filter((a) => a.team === team)
      .sort((a, b) => (info.mode === 'deathmatch' ? b.score - a.score : info.mode === 'armsrace' ? b.level - a.level : 0) || b.kills - a.kills || b.damageDealt - a.damageDealt)
      .map((a) => {
        const hs = a.kills ? Math.round((a.headKills / a.kills) * 100) : 0;
        const adr = respawn ? Math.round(a.damageDealt) : Math.round(a.damageDealt / info.rounds);
        const money = team === me.team && !respawn ? `$${a.money}` : '';
        return `<tr class="${a.alive ? '' : 'dead'}${a.isPlayer ? ' me' : ''}"><td class="nm">${a.isPlayer ? 'You' : esc(a.name)}</td><td class="mo">${money}</td><td>${a.kills}</td><td>${a.assists}</td><td>${a.deaths}</td><td>${hs}%</td><td>${adr}</td><td>${cell(a)}</td></tr>`;
      })
      .join('');
    const head = (team: string, label: string, score: number) => `<thead><tr><th class="nm"><b>${score}</b> ${label}</th><th></th><th>K</th><th>A</th><th>D</th><th>HS%</th><th>${respawn ? 'DMG' : 'ADR'}</th><th>${extra}</th></tr></thead>`;
    const t = (team: 'attack' | 'defend') => `<table class="${team === 'defend' ? 'def' : 'att'}">${head(team, team === 'attack' ? 'Breach' : 'Hold', info.score[team])}<tbody>${rows(team)}</tbody></table>`;
    const order: ('attack' | 'defend')[] = me.team === 'attack' ? ['attack', 'defend'] : ['defend', 'attack'];
    const title = { classic: 'Classic', wingman: 'Wingman', deathmatch: 'Deathmatch', armsrace: 'Arms Race', practice: 'Practice' }[info.mode] ?? '';
    html(this.board, `<p class="bt${info.title ? ' big' : ''}">${info.title ?? title + (respawn ? '' : `, round ${info.rounds}`)}</p>` + order.map(t).join(''));
  }

  /** Damage given and taken this round, shown when you die (like CS's damage report). */
  damageReport(r: DamageReport | null) {
    const el = hudEl('dmgrep');
    el.style.display = r ? 'block' : 'none';
    if (!r) return;
    const by = r.killer ? `Killed by <b class="${r.team}">${esc(r.killer)}</b> with ${esc(r.weapon)}${r.hp ? `, ${r.hp} HP left` : ''}` : `Killed by ${esc(r.weapon)}`;
    const rows = r.rows.map((x) => `<tr><td class="${x.team}">${esc(x.name)}</td><td>${x.given ? `${x.given} in ${x.givenHits}` : '\u2013'}</td><td>${x.taken ? `${x.taken} in ${x.takenHits}` : '\u2013'}</td></tr>`).join('');
    el.innerHTML = `<p>${by}</p>` + (rows ? `<table><thead><tr><th>Enemy</th><th>Given</th><th>Taken</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="sm">No damage traded this round.</p>');
  }

  killcam(k: { killer: string; team: string; weapon: string; hp: number } | null) {
    const el = hudEl('kcam');
    el.style.display = k ? 'block' : 'none';
    document.getElementById('hud')!.classList.toggle('kc', !!k);
    if (k) el.innerHTML = `<b>Killcam</b><span><i class="${k.team}">${esc(k.killer)}</i> \u2014 ${esc(k.weapon)}, ${k.hp} HP left</span><small>Space to skip</small>`;
  }

  private pracKey = '';
  practice(rows: string[][] | null) {
    const el = hudEl('prac');
    el.style.display = rows ? 'block' : 'none';
    const key = JSON.stringify(rows);
    if (!rows || key === this.pracKey) return;
    this.pracKey = key;
    el.innerHTML = '<b>Practice</b>' + rows.map(([k, t]) => `<div><kbd>${esc(k)}</kbd><span>${esc(t)}</span></div>`).join('');
  }

  private modeKey = '';
  modeLine(text: string | null) {
    if (text === this.modeKey) return;
    this.modeKey = text ?? '';
    const el = hudEl('modeline');
    el.style.display = text ? 'block' : 'none';
    el.textContent = text ?? '';
  }

  private insKey = '';
  /** Weapon name, finish and wear while inspecting (F). */
  inspect(label: string | null) {
    if ((label ?? '') === this.insKey) return;
    this.insKey = label ?? '';
    const el = hudEl('inspect');
    el.classList.toggle('on', !!label);
    if (label) el.innerHTML = label;
  }

  /** A chat line from a bot. */
  chat(name: string, team: string, text: string, alive: boolean) {
    const el = hudEl('chat');
    const row = document.createElement('div');
    row.innerHTML = `${alive ? '' : '<i>*dead* </i>'}<b class="${team}">${esc(name)}</b>: ${esc(text)}`;
    el.append(row);
    while (el.children.length > 5) el.firstChild!.remove();
    setTimeout(() => row.remove(), 9000);
  }

  /** Radar centered on the viewer, rotated so up is forward (round, like CS:GO's). */
  drawRadar(cx: number, cz: number, yaw: number, agents: Agent[], spotted: Set<Agent>, team: string) {
    const g = this.rctx, R = this.radar.width / 2, s = this.scale;
    g.clearRect(0, 0, R * 2, R * 2);
    g.save();
    g.beginPath();
    g.arc(R, R, R - 1.5, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = 'rgba(4,6,8,0.72)';
    g.fillRect(0, 0, R * 2, R * 2);
    g.translate(R, R);
    if (this.radarRotate) g.rotate(yaw);
    // the map image is drawn once at 3 px per metre; zoom scales it
    g.drawImage(this.mapImg, (MAP.minX - cx) * s, (MAP.minZ - cz) * s, this.mapImg.width * (s / 3), this.mapImg.height * (s / 3));
    // site letters stay upright
    g.font = '700 15px "Barlow Semi Condensed", Barlow, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const st of SITES) {
      g.save();
      g.translate((st.x - cx) * s, (st.z - cz) * s);
      if (this.radarRotate) g.rotate(-yaw);
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillText(st.id, 1, 1);
      g.fillStyle = '#e0473a'; g.fillText(st.id, 0, 0);
      g.restore();
    }
    for (const a of agents) {
      if (!a.alive || a.isPlayer) continue;
      const mine = a.team === team;
      if (!mine && !spotted.has(a)) continue;
      g.fillStyle = mine ? '#7aa6ff' : '#ff4a3a';
      g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 1.2;
      g.beginPath();
      g.arc((a.pos.x - cx) * s, (a.pos.z - cz) * s, 3.4, 0, Math.PI * 2);
      g.fill(); g.stroke();
    }
    g.restore();
    // you: a white arrow in the middle, pointing the way you look
    g.save();
    g.translate(R, R);
    if (!this.radarRotate) g.rotate(-yaw);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R * 0.55, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5); g.closePath(); g.fill();
    g.fillStyle = '#ffffff'; g.strokeStyle = 'rgba(0,0,0,0.8)'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(0, -6.5); g.lineTo(4.6, 5); g.lineTo(0, 2.6); g.lineTo(-4.6, 5); g.closePath(); g.fill(); g.stroke();
    g.restore();
    // rim
    g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(R, R, R - 1.5, 0, Math.PI * 2); g.stroke();
    // area name above the radar
    const name = areaName(cx, cz);
    if (name !== this.areaShown) { this.areaShown = name; txt(this.area, name); }
  }
  private areaShown = '-';
  private area = $('area');

  frame(dt: number) {
    if (this.hitT > 0) { this.hitT -= dt; if (this.hitT <= 0) this.hitm.style.opacity = '0'; }
    if (this.slotT > 0) { this.slotT -= dt; if (this.slotT <= 0) $('slots').classList.add('idle'); }
    if (this.noticeT > 0) { this.noticeT -= dt; if (this.noticeT <= 0) $('notice').style.opacity = '0'; }
    if (this.dmgT > 0) { this.dmgT -= dt; this.dmg.style.opacity = String(Math.max(0, this.dmgT / 0.35)); }
    if (this.dirT > 0) { this.dirT -= dt; $('dmgdir').style.opacity = String(Math.max(0, Math.min(1, this.dirT / 0.5))); }
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc >= 0.5) {
      this.fps.textContent = `${Math.round(this.fpsN / this.fpsAcc)} fps`;
      this.fpsAcc = 0; this.fpsN = 0;
    }
  }
}

/** Head-and-shoulders portrait for the score bar. */
const AVATAR = '<svg viewBox="0 0 24 27" aria-hidden="true"><circle cx="12" cy="8.5" r="5.6"/><path d="M1.5 27c0-6.6 4.4-10.6 10.5-10.6S22.5 20.4 22.5 27z"/></svg>';

/** Area name for a position: a site, a named spot of the map, or a spawn. */
export function areaName(x: number, z: number) {
  for (const st of SITES) if (Math.hypot(x - st.x, z - st.z) < st.r + 4.5) return `Site ${st.id}`;
  let best = "", bk = 1.5;
  for (const [n, cx, cz, r] of CURRENT.callouts ?? []) {
    const k = Math.hypot(x - cx, z - cz) / r;
    if (k < bk) { bk = k; best = n; }
  }
  if (best) return best;
  for (const team of ['attack', 'defend'] as const) {
    const sp = SPAWNS[team];
    const mx = sp.reduce((a, p) => a + p[0], 0) / sp.length, mz = sp.reduce((a, p) => a + p[1], 0) / sp.length;
    if (Math.hypot(x - mx, z - mz) < 10) return team === 'attack' ? 'Breach Spawn' : 'Hold Spawn';
  }
  return '';
}
