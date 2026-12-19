import { Agent } from './agent';
import { MAP } from './map';
import { Box } from './physics';

const $ = (id: string) => document.getElementById(id)!;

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
  private cross = $('cross');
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
    this.ammo.textContent = w.reloading > 0 ? '…' : String(w.ammo);
    this.reserve.textContent = String(w.reserve);
    this.wname.textContent = w.def.name;
  }

  setRound(time: number, scoreA: number, scoreD: number, agents: Agent[]) {
    const t = Math.max(0, Math.ceil(time));
    this.timer.textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    this.timer.classList.toggle('low', t <= 10);
    this.sA.textContent = String(scoreA);
    this.sD.textContent = String(scoreD);
    const dots = (team: string) => agents.filter((a) => a.team === team).map((a) => `<i class="${a.alive ? '' : 'dead'}${a.isPlayer ? ' me' : ''}">${a.isPlayer ? '★' : a.name[0]}</i>`).join('');
    this.aliveA.innerHTML = dots('attack');
    this.aliveD.innerHTML = dots('defend');
  }

  crosshair(gap: number) {
    this.cross.style.setProperty('--gap', `${Math.round(4 + gap)}px`);
  }

  message(text: string, sub = '') {
    this.center.textContent = text;
    this.sub.textContent = sub;
  }

  hit(head: boolean, kill: boolean) {
    this.hitT = 0.15;
    this.hitm.className = kill ? 'kill' : head ? 'head' : '';
    this.hitm.style.opacity = '1';
  }

  hurt() {
    this.dmgT = 0.35;
    this.dmg.style.opacity = '1';
  }

  kill(killer: Agent, victim: Agent, head: boolean) {
    const row = document.createElement('div');
    const k = document.createElement('span');
    k.className = killer.team;
    k.textContent = killer.name;
    const v = document.createElement('span');
    v.className = victim.team;
    v.textContent = victim.name;
    row.append(k, document.createTextNode(head ? ' ⌖ ' : ' → '), v);
    if (killer.isPlayer || victim.isPlayer) row.classList.add('mine');
    this.feed.prepend(row);
    while (this.feed.children.length > 5) this.feed.lastChild!.remove();
    setTimeout(() => row.remove(), 6000);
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
    g.arc(R, R, R - 1, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = 'rgba(10,12,16,0.7)';
    g.fillRect(0, 0, R * 2, R * 2);
    g.translate(R, R);
    g.rotate(yaw);
    g.drawImage(this.mapImg, (MAP.minX - cx) * s, (MAP.minZ - cz) * s);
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
    g.beginPath();
    g.moveTo(R - 18, R - 30); g.lineTo(R, R); g.lineTo(R + 18, R - 30);
    g.stroke();
  }

  frame(dt: number) {
    if (this.hitT > 0) { this.hitT -= dt; if (this.hitT <= 0) this.hitm.style.opacity = '0'; }
    if (this.dmgT > 0) { this.dmgT -= dt; this.dmg.style.opacity = String(Math.max(0, this.dmgT / 0.35)); }
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc >= 0.5) {
      this.fps.textContent = `${Math.round(this.fpsN / this.fpsAcc)} fps`;
      this.fpsAcc = 0; this.fpsN = 0;
    }
  }
}
