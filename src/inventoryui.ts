import { loadModels } from './assets';
import { drawItem, dropPreview } from './preview';
import {
  applySticker, buyCase, CASES, caseContents, FIN, itemName, openCapsule, openCase, rarityOf, RARITY, RARITY_ORDER, saveProfile, scrapeSticker,
  STICKER_CAPSULE, STICKERS, STK, tradeUp, wearOf, type Finish, type Item, type Profile, type Rarity,
} from './profile';
import { stickerCanvas } from './skinart';
import { GUNS, type GunId } from './weapons';
import type { Sfx } from './audio';

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const gunName = (g: GunId) => GUNS[g].name;
export const fullName = (it: Item) => itemName(it, gunName);

/** "Field-Tested · 0.2134" style wear line (we use a comma). */
export const wearLine = (it: Item) => (it.kind === 'skin' ? `${wearOf(it.float ?? 0).name}, float ${(it.float ?? 0).toFixed(4)}` : '');
/** Inspect label shown in game (HTML). */
export const inspectLabel = (it: Item) => {
  const f = FIN[it.def];
  return `<b style="color:${RARITY[f.rarity].color}">${esc(fullName(it))}</b><span>${wearOf(it.float ?? 0).name}, float ${(it.float ?? 0).toFixed(4)}, pattern ${it.seed ?? 0}</span>`;
};

type Filter = 'all' | 'guns' | 'knives' | 'stickers' | 'cases';

/**
 * The Inventory tab: your items (equip, stickers), the case store and case opening, and
 * trade-up contracts. Pictures are rendered a few per frame so the screen stays responsive.
 */
export class InventoryUI {
  private sub: 'items' | 'cases' | 'tradeup' = 'items';
  private filter: Filter = 'all';
  private sel: Item | null = null;
  private picks = new Set<string>();
  private q: (() => void)[] = [];
  private ready = false;
  private spin = 0;

  constructor(private host: HTMLElement, private p: Profile, private sfx: Sfx, private onChange: () => void) {
    loadModels().then(() => { this.ready = true; this.render(); });
    const pump = () => {
      requestAnimationFrame(pump);
      for (let k = 0; k < 2 && this.q.length; k++) this.q.shift()!();
    };
    pump();
  }

  /** Queue a picture of an item into a canvas. */
  private pic(c: HTMLCanvasElement, it: Item) {
    if (!this.ready) return;
    this.q.push(() => { if (c.isConnected) drawItem(c, it); });
  }

  render() {
    const h = this.host;
    this.q = [];
    h.innerHTML = `
      <h2>Inventory</h2>
      <div class="subtabs" role="tablist">
        ${(['items', 'cases', 'tradeup'] as const).map((t) => `<button role="tab" data-sub="${t}" aria-selected="${this.sub === t}">${{ items: 'My items', cases: 'Cases and store', tradeup: 'Trade up' }[t]}</button>`).join('')}
      </div>
      <div class="invbody"></div>`;
    h.querySelectorAll<HTMLButtonElement>('[data-sub]').forEach((b) => b.addEventListener('click', () => { this.sub = b.dataset.sub as typeof this.sub; this.sel = null; this.render(); }));
    const body = h.querySelector<HTMLElement>('.invbody')!;
    if (this.sub === 'items') this.items(body);
    else if (this.sub === 'cases') this.cases(body);
    else this.tradeup(body);
  }

  private card(it: Item, extra = '') {
    const r = rarityOf(it);
    const eq = Object.values(this.p.equipped).includes(it.uid);
    const sub = it.kind === 'skin' ? wearOf(it.float ?? 0).name : it.kind === 'sticker' ? 'Sticker' : 'Container';
    return `<button class="icard ${extra}" data-uid="${it.uid}" style="--rc:${RARITY[r].color}">
      ${it.kind === 'skin' ? '<canvas width="256" height="128"></canvas>' : it.kind === 'sticker' ? '<canvas class="stk" width="128" height="128"></canvas>' : `<i class="crate" style="--cc:${this.caseColor(it.def)}"></i>`}
      ${eq ? '<em>Equipped</em>' : ''}
      <b>${esc(fullName(it))}</b><small>${sub}</small></button>`;
  }
  private caseColor(id: string) { return id === 'capsule' ? STICKER_CAPSULE.color : CASES.find((c) => c.id === id)?.color ?? '#777'; }

  private paintCards(root: HTMLElement) {
    root.querySelectorAll<HTMLButtonElement>('.icard').forEach((b) => {
      const it = this.p.items.find((i) => i.uid === b.dataset.uid);
      const c = b.querySelector('canvas');
      if (!it || !c) return;
      if (it.kind === 'skin') this.pic(c, it);
      else if (it.kind === 'sticker') c.getContext('2d')!.drawImage(stickerCanvas(it.def, 128), 0, 0);
    });
  }

  private sorted(list: Item[]) {
    return list.slice().sort((a, b) => RARITY_ORDER.indexOf(rarityOf(b)) - RARITY_ORDER.indexOf(rarityOf(a)) || b.at - a.at);
  }

  // ------------------------------------------------------------------ my items

  private items(body: HTMLElement) {
    const f = this.filter;
    const list = this.sorted(this.p.items.filter((i) =>
      f === 'all' || (f === 'guns' && i.kind === 'skin' && FIN[i.def].gun !== 'knife') || (f === 'knives' && i.kind === 'skin' && FIN[i.def].gun === 'knife')
      || (f === 'stickers' && i.kind === 'sticker') || (f === 'cases' && i.kind === 'case')));
    body.innerHTML = `
      <div class="chips">${(['all', 'guns', 'knives', 'stickers', 'cases'] as Filter[]).map((x) => `<button data-f="${x}" aria-pressed="${x === f}">${{ all: 'All', guns: 'Weapons', knives: 'Knives', stickers: 'Stickers', cases: 'Cases' }[x]}</button>`).join('')}<span class="count">${this.p.items.length} items</span></div>
      <div class="invsplit">
        <div class="grid">${list.map((it) => this.card(it, this.sel?.uid === it.uid ? 'sel' : '')).join('') || '<p class="empty">Nothing here yet. Play matches to earn points and drops, then open cases in Cases and store.</p>'}</div>
        <aside class="detail"></aside>
      </div>`;
    body.querySelectorAll<HTMLButtonElement>('[data-f]').forEach((b) => b.addEventListener('click', () => { this.filter = b.dataset.f as Filter; this.render(); }));
    body.querySelectorAll<HTMLButtonElement>('.icard').forEach((b) => b.addEventListener('click', () => {
      this.sel = this.p.items.find((i) => i.uid === b.dataset.uid) ?? null;
      body.querySelectorAll('.icard').forEach((x) => x.classList.toggle('sel', x === b));
      this.detail(body.querySelector('.detail')!);
    }));
    this.paintCards(body);
    if (!this.sel && list.length) this.sel = list[0];
    this.detail(body.querySelector('.detail')!);
  }

  private detail(d: HTMLElement) {
    const it = this.sel && this.p.items.find((i) => i.uid === this.sel!.uid);
    if (!it) { d.innerHTML = '<p class="empty">Pick an item to see it here.</p>'; return; }
    const r = rarityOf(it);
    const head = `<p class="rar" style="color:${RARITY[r].color}">${RARITY[r].name}${it.kind === 'skin' && FIN[it.def].gun === 'knife' ? ' knife' : ''}</p><h3>${esc(fullName(it))}</h3>`;
    if (it.kind === 'case') {
      const n = this.p.items.filter((i) => i.kind === 'case' && i.def === it.def).length;
      d.innerHTML = `${head}<i class="crate big" style="--cc:${this.caseColor(it.def)}"></i><p class="sm">You have ${n}. Opening is free: cases are bought with points, not keys.</p><div class="btns"><button class="open">Open case</button></div>`;
      d.querySelector('.open')!.addEventListener('click', () => this.open(it));
      return;
    }
    if (it.kind === 'sticker') {
      d.innerHTML = `${head}<canvas class="bigstk" width="200" height="200"></canvas><p class="sm">Put it on a weapon: pick the weapon, then Apply sticker.</p>`;
      d.querySelector<HTMLCanvasElement>('canvas')!.getContext('2d')!.drawImage(stickerCanvas(it.def, 200), 0, 0);
      return;
    }
    const f = FIN[it.def];
    const slot = f.gun;
    const eq = this.p.equipped[slot] === it.uid;
    const myStickers = this.p.items.filter((i) => i.kind === 'sticker');
    const st = it.stickers ?? [null, null, null, null];
    d.innerHTML = `${head}
      <canvas class="big" width="560" height="280" title="Drag to turn"></canvas>
      <dl><dt>Wear</dt><dd>${wearOf(it.float ?? 0).name}</dd><dt>Float</dt><dd>${(it.float ?? 0).toFixed(6)}</dd><dt>Pattern</dt><dd>${it.seed ?? 0}</dd><dt>Collection</dt><dd>${esc(CASES.find((c) => c.finishes.includes(f.id))?.name.replace(' Case', ' Collection') ?? '')}</dd></dl>
      <div class="wearbar"><i style="left:${(it.float ?? 0) * 100}%"></i></div>
      ${f.gun !== 'knife' ? `<p class="lbl">Stickers</p><div class="slots">${st.map((s, i) => `<button class="slot" data-slot="${i}" title="${s ? 'Click to scrape off' : 'Empty'}">${s ? '<canvas width="64" height="64"></canvas>' : ''}<small>${s ? esc(STK[s].name) : 'Empty'}</small></button>`).join('')}</div>` : ''}
      <div class="btns">
        <button class="eq">${eq ? 'Unequip' : `Equip on ${f.gun === 'knife' ? 'knife' : gunName(f.gun as GunId)}`}</button>
        ${f.gun !== 'knife' && myStickers.length && st.some((x) => !x) ? '<button class="ghost apply">Apply sticker</button>' : ''}
      </div>
      <div class="picker"></div>`;
    const big = d.querySelector<HTMLCanvasElement>('canvas.big')!;
    this.spin = 0;
    const draw = () => { if (this.ready) drawItem(big, it, this.spin, 0.2); };
    draw();
    let drag = false, lx = 0;
    big.addEventListener('pointerdown', (e) => { drag = true; lx = e.clientX; big.setPointerCapture(e.pointerId); });
    big.addEventListener('pointermove', (e) => { if (!drag) return; this.spin += (e.clientX - lx) * 0.012; lx = e.clientX; draw(); });
    big.addEventListener('pointerup', () => { drag = false; });
    d.querySelectorAll<HTMLButtonElement>('.slot').forEach((b) => {
      const i = Number(b.dataset.slot), s = st[i];
      const c = b.querySelector('canvas');
      if (s && c) c.getContext('2d')!.drawImage(stickerCanvas(s, 64), 0, 0);
      b.addEventListener('click', () => {
        if (!s) return;
        scrapeSticker(this.p, it.uid, i);
        dropPreview(it.uid);
        this.onChange();
        this.render();
      });
    });
    d.querySelector('.eq')!.addEventListener('click', () => {
      if (eq) delete this.p.equipped[slot]; else this.p.equipped[slot] = it.uid;
      saveProfile(this.p);
      this.onChange();
      this.render();
    });
    d.querySelector('.apply')?.addEventListener('click', () => {
      const pk = d.querySelector<HTMLElement>('.picker')!;
      const free = st.findIndex((x) => !x);
      pk.innerHTML = `<p class="lbl">Pick a sticker for slot ${free + 1}. It is used up, and scraping it off destroys it.</p><div class="stkpick">${myStickers.map((s) => `<button data-uid="${s.uid}" title="${esc(STK[s.def].name)}"><canvas width="72" height="72"></canvas></button>`).join('')}</div>`;
      pk.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
        const s = myStickers.find((x) => x.uid === b.dataset.uid)!;
        b.querySelector('canvas')!.getContext('2d')!.drawImage(stickerCanvas(s.def, 72), 0, 0);
        b.addEventListener('click', () => {
          applySticker(this.p, it.uid, s.uid, free);
          dropPreview(it.uid);
          this.onChange();
          this.render();
        });
      });
    });
  }

  // ------------------------------------------------------------------ cases

  private cases(body: HTMLElement) {
    const boxes = [...CASES.map((c) => ({ id: c.id, name: c.name, price: c.price, color: c.color })), { ...STICKER_CAPSULE }];
    body.innerHTML = `<p class="lead">Points come from playing matches. Cases cost points; opening them is free.</p><div class="cases">${boxes.map((b) => {
      const own = this.p.items.filter((i) => i.kind === 'case' && i.def === b.id).length;
      return `<section class="case" data-case="${b.id}">
        <header><i class="crate" style="--cc:${b.color}"></i><div><h3>${b.name}</h3><p>${b.price} points. You have ${own}.</p></div></header>
        <div class="btns"><button class="buy" ${this.p.points < b.price ? 'disabled' : ''}>Buy for ${b.price}</button><button class="ghost open" ${own ? '' : 'disabled'}>Open</button></div>
        <div class="contents"></div>
      </section>`;
    }).join('')}</div>`;
    for (const sec of body.querySelectorAll<HTMLElement>('.case')) {
      const id = sec.dataset.case!;
      sec.querySelector('.buy')!.addEventListener('click', () => { if (buyCase(this.p, id)) { this.sfx.buy(); this.onChange(); this.render(); } });
      sec.querySelector('.open')!.addEventListener('click', () => { const it = this.p.items.find((i) => i.kind === 'case' && i.def === id); if (it) this.open(it); });
      const cont = sec.querySelector<HTMLElement>('.contents')!;
      if (id === 'capsule') {
        cont.innerHTML = STICKERS.map((s) => `<span class="ctile" style="--rc:${RARITY[s.rarity].color}"><canvas width="56" height="56"></canvas><small>${esc(s.name)}</small></span>`).join('');
        cont.querySelectorAll('canvas').forEach((c, i) => c.getContext('2d')!.drawImage(stickerCanvas(STICKERS[i].id, 56), 0, 0));
      } else {
        const list = caseContents(id).slice().sort((a, b) => RARITY_ORDER.indexOf(b.rarity) - RARITY_ORDER.indexOf(a.rarity));
        cont.innerHTML = list.map((f) => `<span class="ctile wide" style="--rc:${RARITY[f.rarity].color}">${f.rarity === 'special' ? '<b class="gold">\u2605</b>' : '<canvas width="128" height="64"></canvas>'}<small>${esc(f.gun === 'knife' ? 'Rare special item' : `${gunName(f.gun as GunId)} | ${f.name}`)}</small></span>`).join('');
        cont.querySelectorAll<HTMLElement>('.ctile').forEach((m, i) => { const c = m.querySelector('canvas'); if (c) this.pic(c, finPreview(list[i])); });
      }
    }
  }

  /** Case opening: a reel of items slides past the marker and stops on what you won. */
  private open(caseItem: Item) {
    const capsule = caseItem.def === 'capsule';
    const won = capsule ? (this.p.items = this.p.items.filter((i) => i.uid !== caseItem.uid), openCapsule(this.p)) : openCase(this.p, caseItem);
    this.onChange();
    const N = 56, WIN = 48;
    const pool: { r: Rarity; draw: (c: HTMLCanvasElement) => void; name: string }[] = [];
    const fake = () => {
      if (capsule) { const s = STICKERS[Math.floor(Math.random() * STICKERS.length)]; return { r: s.rarity, name: s.name, draw: (c: HTMLCanvasElement) => c.getContext('2d')!.drawImage(stickerCanvas(s.id, 96), 16, 0, 96, 96) }; }
      // weighted like the real odds so the reel looks honest
      const list = caseContents(caseItem.def);
      const u = Math.random();
      const r: Rarity = u < 0.006 ? 'special' : u < 0.02 ? 'covert' : u < 0.08 ? 'classified' : u < 0.3 ? 'restricted' : 'milspec';
      const of = list.filter((f) => f.rarity === r);
      const f = of[Math.floor(Math.random() * of.length)] ?? list[0];
      return { r: f.rarity, name: f.gun === 'knife' ? '\u2605 Rare special item' : `${gunName(f.gun as GunId)} | ${f.name}`, draw: (c: HTMLCanvasElement) => (f.rarity === 'special' ? goldStar(c) : drawItem(c, finPreview(f))) };
    };
    for (let i = 0; i < N; i++) pool.push(i === WIN ? {
      r: rarityOf(won), name: won.kind === 'skin' && FIN[won.def].gun === 'knife' ? '\u2605 Rare special item' : fullName(won).replace(/^Sticker \| /, ''),
      draw: (c) => (won.kind === 'sticker' ? c.getContext('2d')!.drawImage(stickerCanvas(won.def, 96), 16, 0, 96, 96) : FIN[won.def].gun === 'knife' ? goldStar(c) : drawItem(c, won)),
    } : fake());
    const ov = document.createElement('div');
    ov.className = 'reelov';
    ov.innerHTML = `<div class="reelbox"><h3>Opening ${esc(fullName(caseItem))}</h3><div class="reel"><div class="strip">${pool.map((x) => `<span class="rc" style="--rc:${RARITY[x.r].color}"><canvas width="128" height="96"></canvas><small>${esc(x.name)}</small></span>`).join('')}</div><i class="marker"></i></div><div class="won"></div></div>`;
    document.body.append(ov);
    const strip = ov.querySelector<HTMLElement>('.strip')!;
    const cvs = [...strip.querySelectorAll('canvas')];
    // draw the cards near the winner first, so the stop is never blank
    const order = [...Array(N).keys()].sort((a, b) => Math.abs(a - WIN) - Math.abs(b - WIN));
    const ready = this.ready;
    const drawAll = (k = 0) => { for (let n = 0; n < 6 && k < order.length; n++, k++) if (ready) pool[order[k]].draw(cvs[order[k]]); if (k < order.length) requestAnimationFrame(() => drawAll(k)); };
    drawAll();
    const CW = 148; // card width + gap (see CSS)
    const reelW = ov.querySelector<HTMLElement>('.reel')!.clientWidth;
    const target = WIN * CW + CW / 2 - reelW / 2 + (Math.random() - 0.5) * (CW * 0.7);
    const t0 = performance.now(), dur = 5600;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let lastCard = -1;
    const step = (now: number) => {
      const k = calm ? 1 : Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - k, 4);
      const x = target * e;
      strip.style.transform = `translateX(${-x}px)`;
      const card = Math.floor((x + reelW / 2) / CW);
      if (card !== lastCard) { lastCard = card; if (k < 1) this.sfx.reelTick(); }
      if (k < 1) requestAnimationFrame(step);
      else this.reveal(ov, won);
    };
    setTimeout(() => requestAnimationFrame(step), 250);
  }

  private reveal(ov: HTMLElement, it: Item) {
    const r = rarityOf(it);
    this.sfx.reveal(RARITY_ORDER.indexOf(r));
    const w = ov.querySelector<HTMLElement>('.won')!;
    w.style.setProperty('--rc', RARITY[r].color);
    w.innerHTML = `<canvas width="480" height="240"></canvas><p class="rar" style="color:${RARITY[r].color}">${RARITY[r].name}</p><h3>${esc(fullName(it))}</h3><p>${wearLine(it)}</p>
      <div class="btns">${it.kind === 'skin' ? '<button class="eq">Equip</button>' : ''}<button class="ghost done">Close</button></div>`;
    const c = w.querySelector('canvas')!;
    if (it.kind === 'skin') drawItem(c, it, 0, 0.2); else c.getContext('2d')!.drawImage(stickerCanvas(it.def, 200), 140, 20);
    ov.classList.add('done');
    w.querySelector('.eq')?.addEventListener('click', () => { this.p.equipped[FIN[it.def].gun] = it.uid; saveProfile(this.p); this.onChange(); close(); });
    const close = () => { ov.remove(); this.sel = it; this.sub = 'items'; this.filter = 'all'; this.render(); };
    w.querySelector('.done')!.addEventListener('click', close);
  }

  // ------------------------------------------------------------------ trade up

  private tradeup(body: HTMLElement) {
    const skins = this.sorted(this.p.items.filter((i) => i.kind === 'skin' && FIN[i.def].rarity !== 'covert' && FIN[i.def].rarity !== 'special'));
    for (const u of [...this.picks]) if (!skins.some((s) => s.uid === u)) this.picks.delete(u);
    const picked = skins.filter((s) => this.picks.has(s.uid));
    const rar = picked[0] ? FIN[picked[0].def].rarity : null;
    const next = rar ? RARITY_ORDER[RARITY_ORDER.indexOf(rar) + 1] : null;
    // outcomes: every finish of the next rarity in the inputs' collections, weighted by inputs per collection
    const odds = new Map<string, number>();
    if (next) for (const s of picked) {
      const col = CASES.find((c) => c.finishes.includes(s.def));
      const outs = (col?.finishes ?? []).map((id) => FIN[id]).filter((f) => f.rarity === next);
      for (const f of outs) odds.set(f.id, (odds.get(f.id) ?? 0) + 1 / outs.length / picked.length);
    }
    body.innerHTML = `<p class="lead">Pick 10 weapon finishes of the same rarity. You get one finish of the next rarity up, from the collections you put in. Its wear is the average of the ten.</p>
      <div class="tuhead"><b>${picked.length} of 10</b>${rar ? ` <span style="color:${RARITY[rar].color}">${RARITY[rar].name}</span> to <span style="color:${RARITY[next!].color}">${RARITY[next!].name}</span>` : ''}<button class="sign" ${picked.length === 10 && odds.size ? '' : 'disabled'}>Sign contract</button>${picked.length ? '<button class="ghost clear">Clear</button>' : ''}</div>
      ${odds.size ? `<p class="lbl">Possible results</p><div class="odds">${[...odds].map(([id, o]) => `<span style="--rc:${RARITY[FIN[id].rarity].color}">${esc(gunName(FIN[id].gun as GunId))} | ${esc(FIN[id].name)} <b>${Math.round(o * 100)}%</b></span>`).join('')}</div>` : ''}
      <div class="grid">${skins.map((it) => this.card(it, (this.picks.has(it.uid) ? 'sel' : '') + (rar && FIN[it.def].rarity !== rar ? ' off' : ''))).join('') || '<p class="empty">You need weapon finishes for this. Open some cases first.</p>'}</div>`;
    body.querySelectorAll<HTMLButtonElement>('.icard').forEach((b) => b.addEventListener('click', () => {
      const u = b.dataset.uid!;
      const it = skins.find((s) => s.uid === u)!;
      if (this.picks.has(u)) this.picks.delete(u);
      else if (this.picks.size < 10 && (!rar || FIN[it.def].rarity === rar)) this.picks.add(u);
      this.render();
    }));
    body.querySelector('.clear')?.addEventListener('click', () => { this.picks.clear(); this.render(); });
    body.querySelector('.sign')?.addEventListener('click', () => {
      const out = tradeUp(this.p, [...this.picks]);
      this.picks.clear();
      this.onChange();
      if (!out) { this.render(); return; }
      const ov = document.createElement('div');
      ov.className = 'reelov';
      ov.innerHTML = '<div class="reelbox"><h3>Trade-up contract</h3><div class="won"></div></div>';
      document.body.append(ov);
      this.reveal(ov, out);
    });
    this.paintCards(body);
  }
}

/** A stand-in item to picture a finish (case contents and reels). */
const previews = new Map<string, Item>();
function finPreview(f: Finish): Item {
  let it = previews.get(f.id);
  if (!it) { it = { uid: 'fin:' + f.id, kind: 'skin', def: f.id, float: 0.08, seed: 7, stickers: [null, null, null, null], at: 0 }; previews.set(f.id, it); }
  return it;
}
function goldStar(c: HTMLCanvasElement) {
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = '#e4ae39';
  g.font = `700 ${c.height * 0.7}px system-ui`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('\u2605', c.width / 2, c.height / 2);
}
