/**
 * The second half of the tutorial: training on a real map. Runs inside a practice match, one step at
 * a time. Each step sets up what it needs (targets, guns, the charge) and watches what you do.
 */
import * as THREE from 'three';
import type { Input } from './input';
import type { Match } from './match';
import { SITES, SPAWNS } from './map';
import { keyLabel, type ActionId } from './settings';
import { skipLabel } from './skip';

interface Tick { text: string; done: () => boolean }
interface Step {
  title: string;
  text: string;
  ticks: Tick[];
  enter?: () => void;
  each?: () => void;
  goal?: () => [number, number] | null;
  /** Parts of the HUD or the buy menu to point at (a value for data-teach on #hud). */
  teach?: string | (() => string);
  /** Said after a while on the same step. */
  stuck?: string;
}

const _v = new THREE.Vector3();
const GOLD = 0xe8b85c;
/** Seconds on one step before a tip, and before Enter moves on whatever happened. */
const TIP_AT = 45, PASS_AT = 120;

export class Coach {
  /** All steps done: the end card is up. */
  finished = false;
  /** The player may defuse their own charge now (they let go of the key after planting). */
  canDefuse = false;
  /** The charge is in play: the match runs planting and defusing. */
  charge = false;
  private i = -1;
  private steps: Step[] = [];
  private got: boolean[] = [];
  private t = 0;
  private wait = 0;
  // what the player did since the step began
  private turned = 0;
  private seen = new Set<string>();
  private kills0 = 0;
  private yaw0 = 0;
  private range: [number, number];
  private el: HTMLElement;
  private chip: HTMLElement;
  private beam = new THREE.Group();
  private trail: THREE.InstancedMesh;
  private trailT = 0;
  private html = '';
  /** The scoreboard is up: make room for it. */
  private tab = false;

  constructor(private m: Match, from: number, private reached: (i: number) => void, private onDone: () => void) {
    this.el = document.createElement('div');
    this.el.id = 'coach';
    this.el.setAttribute('role', 'status');
    this.chip = document.createElement('div');
    this.chip.id = 'coachgo';
    document.getElementById('hud')!.append(this.el, this.chip);
    // the spot the shooting steps are done from: a little way up the street from spawn
    this.range = this.open(SPAWNS.attack[0][0] + 9, SPAWNS.attack[0][1] + 2);
    const mat = (o: number) => new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.25, 40), mat(0.95));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 5, 28, 1, true), mat(0.16));
    pole.position.y = 2.5;
    this.beam.add(ring, pole);
    this.beam.visible = false;
    this.trail = new THREE.InstancedMesh(new THREE.CircleGeometry(0.13, 12).rotateX(-Math.PI / 2), mat(0.9), 90);
    this.trail.frustumCulled = false;
    this.trail.count = 0;
    m.scene.add(this.beam, this.trail);
    for (const b of m.bots) m.hideTarget(b);
    this.steps = this.script();
    const n = Math.min(Math.max(0, from), this.steps.length - 1);
    m.player.money = 5000;
    this.go(n);
  }

  dispose() {
    this.el.remove();
    this.chip.remove();
    this.m.scene.remove(this.beam, this.trail);
    this.trail.dispose();
    delete document.getElementById('hud')!.dataset.teach;
  }

  /** The key an action is on right now, as a key cap. */
  private k(a: ActionId) { return `<kbd>${keyLabel(this.m.settings.binds[a]?.[0] ?? '?')}</kbd>`; }

  private script(): Step[] {
    const m = this.m, p = m.player, k = (a: ActionId) => this.k(a);
    const did = (id: string) => () => this.seen.has(id);
    const kills = (n: number) => () => p.kills - this.kills0 >= n;
    const rifle = () => { if (!p.hasRifle || p.weapons.rifle.def.gun === 'awm') p.give('ak47'); p.armor = Math.max(p.armor, 100); p.helmet = true; };
    const near = (x: number, z: number, r: number) => Math.hypot(p.pos.x - x, p.pos.z - z) < r;
    const [rx, rz] = this.range;
    const toRange = (): [number, number] | null => (near(rx, rz, 5) ? null : [rx, rz]);
    return [
      { title: 'Look around', text: `${m.settings.pointer === 'trackpad' ? 'Slide a finger on the trackpad' : 'Move the mouse'} to turn. If it feels too slow or too fast, press ${k('sensdown')} or ${k('sensup')}.`,
        ticks: [{ text: 'Turn all the way round', done: () => this.turned > 5 }] },
      { title: 'Read your screen', text: 'The lit parts matter most: the map, your money, your health and armour, your gun\u2019s ammo.', teach: 'hud',
        ticks: [{ text: `Press ${k('use')} when you\u2019ve found all four`, done: did('use') }] },
      { title: 'Walk to the light', text: `${k('forward')} ${k('left')} ${k('back')} ${k('right')} move you. Follow the dots.`, goal: () => [rx, rz],
        ticks: [{ text: 'Reach the light', done: () => near(rx, rz, 1.4) }], stuck: `Turn until you see the tall light, then hold ${k('forward')}.` },
      { title: 'Move like a pro', text: 'Running is loud and enemies hear it. Walking is silent. Crouching makes you smaller and steadies your aim.',
        ticks: [
          { text: `Jump with ${k('jump')}`, done: did('jump') },
          { text: `Crouch with ${k('crouch')}`, done: did('crouch') },
          { text: `Hold ${k('walk')} and move to walk silently`, done: did('walk') },
        ] },
      { title: 'Take a shot', text: `Put the crosshair on the target\u2019s head and press ${k('fire')}. Headshots do about four times the damage.`, enter: () => { p.switchTo('pistol'); this.targets([[13, 0]]); },
        goal: toRange, ticks: [{ text: 'Drop the target', done: kills(1) }], stuck: 'It stands up the street, straight ahead from where the light was.' },
      { title: 'Reload', text: 'The number at the bottom right is what\u2019s left in the gun. Reload behind cover, never in the open.', teach: 'ammo',
        ticks: [{ text: `Press ${k('reload')}`, done: did('reload') }], enter: () => { const w = p.weapon; if (w.ammo === w.def.mag) w.ammo -= 3; } },
      { title: 'Buy a gun', text: 'Each round starts with a few seconds to shop. Kills, plants and round wins pay you. Right click sells something back.', teach: () => (!p.hasRifle ? 'rifle' : 'armor'),
        enter: () => { p.hasRifle = false; p.armor = 0; p.helmet = false; p.receipts.length = 0; if (p.current === 'rifle') p.switchTo('pistol', true); p.money = 5000; },
        each: () => { if (p.money < 3700) p.money = p.hasRifle ? Math.max(p.money, 1000) : 3700; },
        ticks: [
          { text: `Open the buy menu with ${k('buy')}`, done: () => m.buyOpen || p.hasRifle },
          { text: 'Buy a rifle: the AK-47 is a good one', done: () => p.hasRifle },
          { text: 'Buy Kevlar + helmet', done: () => p.armor > 0 && p.helmet },
          { text: `Close it with ${k('buy')}`, done: () => p.hasRifle && p.armor > 0 && !m.buyOpen },
        ] },
      { title: 'Stop, then shoot', text: 'Bullets fly wide while you run, and the gun climbs while you spray. Let go of the keys, fire two or three shots, pause, and go again.', enter: () => { rifle(); p.switchTo('rifle'); this.targets([[14, -2], [19, 1.5], [24, -1]]); },
        goal: toRange, ticks: [1, 2, 3].map((n) => ({ text: `Drop target ${n}`, done: kills(n) })), stuck: 'They stand up the street, one behind the other.' },
      { title: 'Switch weapons', text: `You run faster with the knife out. The wheel or a two-finger scroll switches too, and ${k('lastinv')} goes back to the last one.`, enter: () => { rifle(); this.seen.clear(); },
        ticks: [
          { text: `Take out the knife with ${k('knife')}`, done: did('knife') },
          { text: `Your pistol is on ${k('secondary')}`, done: did('pistol') },
          { text: `Back to the rifle with ${k('primary')}`, done: did('rifle') },
        ] },
      { title: 'Throw a grenade', text: `Smoke blocks the view, a flash blinds, HE hurts, fire keeps people out. Hold ${k('alt')} for a short throw. The dotted line only shows in training.`, enter: () => { Object.assign(p.nades, { flash: 1, smoke: 1, he: 1, molotov: 1 }); },
        ticks: [
          { text: `Take one out with ${k('grenade')}. Press it again for the next`, done: () => p.hand === 'nade' || this.seen.has('throw') },
          { text: `Throw it with ${k('fire')}`, done: did('throw') },
        ] },
      { title: 'Use a scope', text: 'The AWM drops anyone with one hit to the body, but it needs a clear view and you move slowly with it.', enter: () => { p.give('awm'); p.switchTo('rifle', true); this.targets([[34, 0]]); },
        each: () => { if (!p.hasRifle || p.weapons.rifle.def.gun !== 'awm') { p.give('awm'); p.switchTo('rifle', true); } }, goal: toRange,
        ticks: [
          { text: `Zoom with ${k('alt')}`, done: () => p.scoped || kills(1)() },
          { text: 'Hit the target far up the street', done: kills(1) },
        ], stuck: 'It stands past the doorway at the end of the street. Look down the middle.' },
      { title: 'Plant the charge', text: 'This is how Breach wins. You carry it now. Follow the dots to site A; the map shows where the sites are.', enter: () => { rifle(); p.switchTo('rifle'); m.giveCharge(); this.charge = true; this.canDefuse = false; },
        goal: () => { const s = m.charge.site; return near(s.x, s.z, s.r * 0.7) ? null : [s.x, s.z]; },
        ticks: [
          { text: 'Reach the site', done: () => SITES.some((s) => near(s.x, s.z, s.r)) },
          { text: `Stand still and hold ${k('use')}`, done: () => m.charge.state === 'planted' || m.charge.state === 'defused' },
        ], stuck: 'The dots on the ground lead all the way there.' },
      { title: 'Now defuse it', text: 'Once planted, Breach guards it for 40 seconds until it blows. Hold wins by defusing it: 10 seconds, or 5 with a kit from the buy menu. You have a kit.',
        enter: () => { if (m.charge.state !== 'planted') m.plantAt(...this.open(p.pos.x + 3, p.pos.z)); this.charge = true; this.canDefuse = false; p.kit = true; },
        each: () => { p.kit = true; m.charge.timer = Math.max(m.charge.timer, 25); }, goal: () => (near(m.charge.pos.x, m.charge.pos.z, 1.6) ? null : [m.charge.pos.x, m.charge.pos.z]),
        ticks: [{ text: `Hold ${k('use')} next to the charge`, done: () => m.charge.state === 'defused' }], stuck: 'Get right up to the blinking charge, stand still, and keep the key held until the bar fills.' },
      { title: 'How a match goes', text: 'A round ends when one team is out, the charge blows or is defused, or time runs out. Sides swap after 12 rounds, and the first team to 13 wins. Short on money? Save a round and buy properly in the next.', enter: () => { this.charge = false; },
        ticks: [
          { text: `Hold ${k('scores')} for the scoreboard`, done: did('scores') },
          { text: `Press ${k('use')} to finish training`, done: () => this.seen.has('scores') && this.seen.has('use2') },
        ] },
    ];
  }

  /** The free spot nearest to a point. */
  private open(x: number, z: number): [number, number] {
    const n = this.m.map.nav, c = n.center(...n.nearestFree(...n.toCell(x, z)));
    return [c.x, c.z];
  }

  /** Stand targets up the street from the range: [distance, sideways]. Each one is in plain sight from it. */
  private targets(at: [number, number][]) {
    const m = this.m, [rx, rz] = this.range;
    const eye = new THREE.Vector3(rx, m.player.pos.y + 2.3, rz), to = new THREE.Vector3();
    m.bots.forEach((b, i) => {
      if (!at[i]) { m.hideTarget(b); return; }
      const [d, side] = at[i];
      let spot: [number, number] = this.open(rx + d, rz + side);
      search: for (const back of [0, -2, 2, -4, -6, -8, -10]) for (const s of [side, side * 0.5, 0, 1, -1, 2, -2, 3, -3]) {
        const [x, z] = this.open(rx + d + back, rz + s);
        if (Math.abs(x - (rx + d + back)) > 1.2 || Math.abs(z - (rz + s)) > 1.2) continue;
        if (m.map.world.clear(eye, to.set(x, eye.y - 0.2, z)) && m.map.world.clear(eye, to.set(x, eye.y - 1.4, z))) { spot = [x, z]; break search; }
      }
      m.standTarget(b, spot[0], spot[1], Math.PI / 2);
    });
  }

  private go(i: number) {
    this.i = i;
    this.t = 0;
    this.turned = 0;
    this.seen.clear();
    this.kills0 = this.m.player.kills;
    this.yaw0 = this.m.player.yaw;
    const s = this.steps[i];
    this.got = s.ticks.map(() => false);
    s.enter?.();
    this.trailT = 0;
    this.reached(i);
  }

  /** The match tells us about things that leave no trace. */
  event(id: 'throw') { this.seen.add(id); }

  update(dt: number, input: Input) {
    const m = this.m, p = m.player, s = this.steps[this.i];
    if (this.finished) return;
    this.t += dt;
    this.turned += Math.abs(p.yaw - this.yaw0);
    this.yaw0 = p.yaw;
    if (input.pressed.has('KeyE')) this.seen.add(this.seen.has('scores') ? 'use2' : 'use');
    this.tab = input.down('Tab');
    if (this.tab) this.seen.add('scores');
    if (input.pressed.has('Space')) this.seen.add('jump');
    if (p.crouch > 0.6) this.seen.add('crouch');
    if (input.down('ShiftLeft') && p.speed() > 1 && p.grounded) this.seen.add('walk');
    if (p.weapon.reloading > 0) this.seen.add('reload');
    if (p.hand === 'knife') this.seen.add('knife');
    else if (p.hand === 'gun' && this.seen.has('knife')) this.seen.add(p.current === 'rifle' ? 'rifle' : 'pistol');
    if (this.charge && !input.down('KeyE') && m.charge.state === 'planted') this.canDefuse = true;
    s.each?.();

    if (this.wait > 0) {
      // a moment to see the last tick before the next step
      this.wait -= dt;
      if (this.wait <= 0) {
        if (this.i === this.steps.length - 1) { this.finished = true; this.guide(null, dt); this.onDone(); return; }
        this.go(this.i + 1);
      }
    } else {
      s.ticks.forEach((t, i) => {
        if (!this.got[i] && t.done()) { this.got[i] = true; m.sfx.buy(); }
      });
      const pass = this.t > PASS_AT && input.raw.has('Enter');
      if (pass || this.got.every(Boolean)) { if (pass) m.openBuy(false); this.wait = 0.9; m.sfx.reveal(1); }
    }
    this.guide(this.wait > 0 ? null : s.goal?.() ?? null, dt);
    this.paint(s);
  }

  private paint(s: Step) {
    const hud = document.getElementById('hud')!;
    const teach = this.wait > 0 ? '' : typeof s.teach === 'function' ? s.teach() : s.teach ?? '';
    if ((hud.dataset.teach ?? '') !== teach) hud.dataset.teach = teach;
    const buying = this.m.buyOpen || this.tab;
    if (this.el.classList.contains('slim') !== buying) this.el.classList.toggle('slim', buying);
    const next = this.got.findIndex((g) => !g);
    const rows = s.ticks.map((t, i) => `<li class="${this.got[i] ? 'ok' : i === next ? 'now' : ''}">${t.text}</li>`).join('');
    const tip = this.wait > 0 ? '' : this.t > PASS_AT ? '<p class="tip">Still stuck? Press <kbd>Enter</kbd> to move on.</p>' : this.t > TIP_AT && s.stuck ? `<p class="tip">${s.stuck}</p>` : '';
    const html = `<small>Training, ${this.i + 1} of ${this.steps.length}</small><i class="tourbar"><b style="width:${((this.i + (this.wait > 0 ? 1 : 0)) / this.steps.length) * 100}%"></b></i><h2>${s.title}</h2><p class="say">${s.text}</p><ul>${rows}</ul>${tip}<div class="holdskip">${skipLabel(this.m.settings.binds)}</div>`;
    if (html !== this.html) { this.html = html; this.el.innerHTML = html; }
  }

  /** The light at the goal, dots along the way there, and an arrow label when it's out of view. */
  private guide(goal: [number, number] | null, dt: number) {
    this.beam.visible = !!goal;
    this.trail.visible = !!goal;
    this.chip.style.display = goal ? 'block' : 'none';
    if (!goal) return;
    const m = this.m, p = m.player, nav = m.map.nav;
    const [gx, gz] = goal, gy = nav.center(...nav.toCell(gx, gz)).y;
    this.beam.position.set(gx, gy, gz);
    this.trailT -= dt;
    if (this.trailT <= 0) {
      this.trailT = 0.4;
      const path = [p.pos.clone(), ...nav.findPath(p.pos, _v.set(gx, gy, gz).clone())];
      const mtx = new THREE.Matrix4();
      let n = 0, left = 1.6;
      for (let i = 1; i < path.length && n < 90; i++) {
        const a = path[i - 1], b = path[i], d = Math.hypot(b.x - a.x, b.z - a.z);
        while (left < d && n < 90) {
          const x = a.x + ((b.x - a.x) * left) / d, z = a.z + ((b.z - a.z) * left) / d;
          this.trail.setMatrixAt(n++, mtx.makeTranslation(x, nav.center(...nav.toCell(x, z)).y + 0.06, z));
          left += 1;
        }
        left -= d;
      }
      this.trail.count = n;
      this.trail.instanceMatrix.needsUpdate = true;
    }
    const far = Math.hypot(gx - p.pos.x, gz - p.pos.z);
    _v.set(gx, gy + 3.2, gz).project(p.camera);
    let x = _v.x, y = _v.y;
    if (_v.z > 1) { x = -x; y = -y; }
    const out = _v.z > 1 || Math.abs(x) > 0.86 || Math.abs(y) > 0.7;
    if (out) { const k = Math.max(Math.abs(x) / 0.86, Math.abs(y) / 0.7, 1e-3); x /= k; y /= k; }
    this.chip.style.transform = `translate(${(((x + 1) / 2) * innerWidth).toFixed(0)}px,${(((1 - y) / 2) * innerHeight).toFixed(0)}px) translate(-50%,-50%)`;
    this.chip.textContent = `${out && Math.abs(x) > 0.5 ? (x < 0 ? '\u25C0 ' : '') : ''}${Math.round(far * 0.86)} m${out && x > 0.5 ? ' \u25B6' : ''}`;
  }
}
