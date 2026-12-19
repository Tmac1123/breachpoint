import { paintCrosshair } from './crosshair';
import type { Settings } from './settings';
import { Agent } from './agent';
import { available, canBuy, CATS, ITEMS, type ItemCat, type ItemId, NADE_MAX, NADE_NAME, type NadeId, NADES, owns, price } from './economy';
import { GUNS, type GunId } from './weapons';
import { itemThumbs } from './thumbs';

const NADE_SHORT: Record<NadeId, string> = { flash: 'Flash', smoke: 'Smoke', he: 'HE', molotov: 'Molotov' };
import { MAP } from './map';
import { Box } from './physics';

const $ = (id: string) => document.getElementById(id)!;

const svgUrl = (vb: string, body: string) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" fill="#f4efe6">${body}</svg>`);
const ICON = {
  knife: svgUrl('0 0 120 40', '<path d="M4 22c18-9 46-14 70-13l6 3v7l-6 2C52 21 26 24 4 22z"/><rect x="80" y="12" width="6" height="12" rx="1"/><rect x="86" y="14" width="30" height="8" rx="3"/>'),
  charge: svgUrl('0 0 60 40', '<rect x="4" y="10" width="52" height="24" rx="3"/><rect x="10" y="4" width="14" height="8" rx="1"/><rect x="38" y="15" width="12" height="7" rx="1" fill="#d8453a"/>'),
  headshot: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="9" r="6.5" fill="none" stroke="#f2f2f2" stroke-width="2"/><circle cx="10" cy="9" r="2"/><path d="M10 0v4M10 14v6M0 9h4M16 9h4" stroke="#f2f2f2" stroke-width="2"/></svg>',
};
/** Kill-feed picture for a weapon's display name. */
function weaponIcon(name: string): string | undefined {
  if (name === 'Knife') return ICON.knife;
  const pics = itemThumbs();
  for (const id of Object.keys(GUNS) as GunId[]) if (GUNS[id].name === name) return pics[id];
  for (const n of NADES) if (NADE_NAME[n] === name) return pics[n];
  return undefined;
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
    g.fillStyle = 'rgba(30,34,40,0.85)';
    g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(190,190,180,0.75)';
    for (const b of boxes) {
      if (b.max.y <= 0.01 || b.min.y > 1) continue;
      g.fillRect((b.min.x - MAP.minX) * this.scale, (b.min.z - MAP.minZ) * this.scale, (b.max.x - b.min.x) * this.scale, (b.max.z - b.min.z) * this.scale);
    }
    this.mapImg = c;
  }

  show(on: boolean) { $('hud').style.display = on ? 'block' : 'none'; }

  setStats(a: Agent) {
    const w = a.weapon;
    this.health.textContent = String(Math.max(0, Math.ceil(a.health)));
    this.health.parentElement!.classList.toggle('low', a.health <= 30);
    this.ammo.textContent = String(w.ammo);
    const box = $('ammobox');
    box.classList.toggle('reloading', w.reloading > 0);
    box.classList.toggle('lowammo', w.ammo <= Math.ceil(w.def.mag * 0.25));
    if (w.reloading > 0) $('rlb').style.width = `${(1 - w.reloading / w.def.reloadTime) * 100}%`;
    this.reserve.textContent = String(w.reserve);
    this.wname.textContent = w.def.name;
  }

  setRound(time: number, scoreA: number, scoreD: number, agents: Agent[], planted = false) {
    const t = Math.max(0, Math.ceil(time));
    this.timer.textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    this.timer.classList.toggle('low', t <= 10 && !planted);
    this.timer.classList.toggle('planted', planted);
    this.sA.textContent = String(scoreA);
    this.sD.textContent = String(scoreD);
    const dots = (team: string) => agents.filter((a) => a.team === team).map((a) => `<i class="${a.alive ? '' : 'dead'}${a.isPlayer ? ' me' : ''}">${a.isPlayer ? '★' : a.name[0]}<b style="width:${Math.max(0, Math.min(100, a.health))}%"></b></i>`).join('');
    this.aliveA.innerHTML = dots('attack');
    this.aliveD.innerHTML = dots('defend');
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
    $('ap').textContent = String(Math.ceil(a.armor));
    $('hpm').style.width = `${Math.max(0, a.health)}%`;
    $('apm').style.width = `${a.armor}%`;
    $('slot1n').textContent = a.weapons.rifle.def.name;
    $('slot2n').textContent = a.weapons.pistol.def.name;
    const pics = itemThumbs();
    const pic = (id: string, src: string | undefined) => { const im = $(id).querySelector('img'); if (im && src && im.getAttribute('src') !== src) im.setAttribute('src', src); };
    pic('slot1', pics[a.weapons.rifle.def.gun]);
    pic('slot2', pics[a.weapons.pistol.def.gun]);
    pic('slot3', ICON.knife);
    pic('slot5', ICON.charge);
    // like CS: the weapon list shows when it changes, then fades back
    const slotKey = `${a.current}|${a.hand}|${a.nadeSel}|${a.hasRifle}|${a.weapons.rifle.def.gun}|${a.weapons.pistol.def.gun}|${NADES.map((n) => a.nades[n]).join()}|${a.carrying}`;
    if (slotKey !== this.slotKey) { this.slotKey = slotKey; this.slotT = 2.5; $('slots').classList.remove('idle'); }
    $('slot5').className = a.carrying ? '' : 'gone';
    $('slot1').className = a.hasRifle ? (a.current === 'rifle' && a.hand === 'gun' ? 'on' : '') : 'gone';
    $('slot2').className = a.current === 'pistol' && a.hand === 'gun' ? 'on' : '';
    $('slot3').className = a.hand === 'knife' ? 'on' : '';
    const nades = NADES.filter((n) => a.nades[n] > 0);
    $('slot4').className = nades.length ? (a.hand === 'nade' ? 'on' : '') : 'gone';
    $('slot4n').innerHTML = nades.map((n) => `<b class="${a.hand === 'nade' && a.nadeSel === n ? 'sel' : ''}">${NADE_SHORT[n]}${a.nades[n] > 1 ? '×' + a.nades[n] : ''}</b>`).join(' ');
    $('kit').style.display = a.kit ? '' : 'none';
  }

  notice(text: string) {
    const n = $('notice');
    n.textContent = text;
    n.style.opacity = '1';
    this.noticeT = 3;
  }

  progress(label: string | null, frac: number) {
    const p = $('prog');
    p.style.display = label ? 'block' : 'none';
    if (label) { $('progl').textContent = label; $('progb').style.width = `${Math.min(100, frac * 100)}%`; }
  }

  hint(text: string) {
    const h = $('hintline');
    h.style.display = text ? 'block' : 'none';
    h.textContent = text;
  }

  private buyKey = '';
  private buyHover: ItemId | null = null;
  /**
   * The buy menu: one column per category, a picture card per item. Mouse moves a cursor
   * (the pointer stays locked) and clicks buy; digits pick a column, then an item.
   */
  buyMenu(a: Agent | null, cat: ItemCat | null = null, cur: { x: number; y: number } | null = null, timeLeft = 0) {
    const el = $('buy'), cursor = $('bcur');
    if (!a) {
      if (this.buyKey) { el.style.display = 'none'; cursor.style.display = 'none'; this.buyKey = ''; this.buyHover = null; }
      return;
    }
    const key = `${cat}|${a.money}|${a.hasRifle}|${a.weapons.rifle.def.gun}|${a.weapons.pistol.def.gun}|${a.armor}|${a.helmet}|${a.kit}|${NADES.map((n) => a.nades[n]).join()}`;
    const fresh = key !== this.buyKey;
    if (fresh) {
      this.buyKey = key;
      this.buyHover = null;
      el.style.display = 'flex';
      const pics = itemThumbs();
      const cols = CATS.map((c, ci) => {
        const list = ITEMS.filter((it) => it.cat === c.id && available(a, it.id));
        const cards = list.map((it, i) => {
          const own = owns(a, it.id), ok = canBuy(a, it.id);
          const nade = (NADES as string[]).includes(it.id) && a.nades[it.id as NadeId] ? `<em>${a.nades[it.id as NadeId]}/${NADE_MAX[it.id as NadeId]}</em>` : '';
          const pic = pics[it.id] ? `<img src="${pics[it.id]}" alt="">` : '';
          return `<div class="card${own ? ' owned' : ok ? '' : ' poor'}" data-id="${it.id}"><kbd>${i + 1}</kbd>${pic}<span class="nm">${it.name}${nade}</span><span class="pr">${own ? 'Owned' : '$' + price(a, it.id)}</span></div>`;
        }).join('');
        return `<section class="${cat === c.id ? 'sel' : ''}"><h4><kbd>${ci + 1}</kbd>${c.name}</h4>${cards}</section>`;
      }).join('');
      el.innerHTML = `<header><h3>Buy</h3><span class="cash">$${a.money.toLocaleString('en-US')}</span><span class="bt" id="buyt"></span><span class="cl"><kbd>B</kbd> Close</span></header><div class="cols${cat ? ' picking' : ''}">${cols}</div><footer id="buyinfo"></footer>`;
    }
    $('buyt').textContent = `Buy time ${Math.max(0, Math.ceil(timeLeft))} s`;
    if (cur) {
      cursor.style.display = 'block';
      cursor.style.transform = `translate(${cur.x}px,${cur.y}px)`;
      // the HUD ignores real pointer events, so hit-test the cards by their boxes
      let hit: HTMLElement | null = null;
      for (const c of el.querySelectorAll<HTMLElement>('.card')) {
        const r = c.getBoundingClientRect();
        if (cur.x >= r.left && cur.x <= r.right && cur.y >= r.top && cur.y <= r.bottom) { hit = c; break; }
      }
      const id = (hit?.dataset.id ?? null) as ItemId | null;
      if (fresh || id !== this.buyHover) {
        el.querySelector('.card.hov')?.classList.remove('hov');
        hit?.classList.add('hov');
        this.buyHover = id;
        const it = id ? ITEMS.find((i) => i.id === id) : null;
        $('buyinfo').textContent = it ? `${it.name}: ${it.desc}` : cat ? 'Press a number to buy from this column. Backspace goes back.' : 'Click an item, or press a column number then an item number. Dying loses what you bought.';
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
  scope(on: boolean) {
    if (on === this.scopedNow) return;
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
    const dyn = this.st.xStyle === 'dynamic' || this.st.xStyle === 'circle';
    const key = `${dyn ? this.gapNow.toFixed(1) : 0}|${offX.toFixed(1)}|${offY.toFixed(1)}|${innerHeight}`;
    if (key === this.xKey) return;
    this.xKey = key;
    paintCrosshair(this.cross, this.st, this.gapNow, offX, offY);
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
    this.hitT = 0.15;
    this.hitm.className = kill ? 'kill' : head ? 'head' : '';
    this.hitm.style.opacity = '1';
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

  kill(killer: Agent, victim: Agent, head: boolean, weapon = '') {
    const row = document.createElement('div');
    const name = (a: Agent) => { const e = document.createElement('span'); e.className = a.team; e.textContent = a.isPlayer ? 'You' : a.name; return e; };
    // the weapon as a silhouette, like CS; fall back to its name
    const src = weaponIcon(weapon);
    let w: HTMLElement;
    if (src) { const im = document.createElement('img'); im.src = src; im.alt = weapon; w = im; }
    else { w = document.createElement('span'); w.className = 'w'; w.textContent = weapon; }
    const parts: Node[] = killer === victim ? [w, name(victim)] : [name(killer), w];
    if (head && killer !== victim) { const h = document.createElement('span'); h.innerHTML = ICON.headshot; h.title = 'Headshot'; parts.push(h.firstChild!); }
    if (killer !== victim) parts.push(name(victim));
    row.append(...parts);
    if (killer.isPlayer || victim.isPlayer) row.classList.add('mine');
    this.feed.prepend(row);
    while (this.feed.children.length > 5) this.feed.lastChild!.remove();
    setTimeout(() => row.remove(), 7000);
  }

  clearFeed() { this.feed.innerHTML = ''; }

  spectate(name: string | null) {
    this.spec.style.display = name ? 'block' : 'none';
    if (name) this.spec.textContent = `Spectating ${name} · click to switch`;
  }

  scoreboard(on: boolean, agents: Agent[]) {
    this.board.style.display = on ? 'block' : 'none';
    if (!on) return;
    const rows = (team: string) => agents
      .filter((a) => a.team === team)
      .sort((a, b) => b.kills - a.kills)
      .map((a) => `<tr class="${a.alive ? '' : 'dead'}${a.isPlayer ? ' me' : ''}"><td>${a.name}</td><td>${a.kills}</td><td>${a.deaths}</td></tr>`)
      .join('');
    this.board.innerHTML = `<table><thead><tr><th>Breach</th><th>K</th><th>D</th></tr></thead><tbody>${rows('attack')}</tbody></table>`
      + `<table class="def"><thead><tr><th>Hold</th><th>K</th><th>D</th></tr></thead><tbody>${rows('defend')}</tbody></table>`;
  }

  /** Radar centered on the viewer, rotated so up is forward. */
  drawRadar(cx: number, cz: number, yaw: number, agents: Agent[], spotted: Set<Agent>, team: string) {
    const g = this.rctx, R = this.radar.width / 2, s = this.scale;
    g.clearRect(0, 0, R * 2, R * 2);
    g.save();
    g.beginPath();
    g.roundRect(1, 1, R * 2 - 2, R * 2 - 2, 10);
    g.clip();
    g.fillStyle = 'rgba(10,12,16,0.7)';
    g.fillRect(0, 0, R * 2, R * 2);
    g.translate(R, R);
    if (this.radarRotate) g.rotate(yaw);
    // the map image is drawn once at 3 px per metre; zoom scales it
    g.drawImage(this.mapImg, (MAP.minX - cx) * s, (MAP.minZ - cz) * s, this.mapImg.width * (s / 3), this.mapImg.height * (s / 3));
    for (const a of agents) {
      if (!a.alive) continue;
      const mine = a.team === team;
      if (!mine && !spotted.has(a)) continue;
      g.fillStyle = a.isPlayer ? '#ffffff' : mine ? '#5aa0ff' : '#ff6a3d';
      g.beginPath();
      g.arc((a.pos.x - cx) * s, (a.pos.z - cz) * s, a.isPlayer ? 3.5 : 3, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
    // view cone
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.save();
    g.translate(R, R);
    if (!this.radarRotate) g.rotate(-yaw);
    g.beginPath();
    g.moveTo(-18, -30); g.lineTo(0, 0); g.lineTo(18, -30);
    g.stroke();
    g.restore();
  }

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
