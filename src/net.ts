import Peer, { type DataConnection, type PeerOptions } from 'peerjs';

/**
 * Peer-to-peer links for "Play with friends" (free: PeerJS's public signalling server only
 * introduces the browsers, then game traffic goes browser to browser over WebRTC).
 * The host's browser runs the match; each friend keeps two channels to it: a reliable one for
 * events (shots, kills, buys, rounds) and an unreliable one for the 20-30 Hz position stream,
 * so one lost packet never holds up the rest.
 */
const PREFIX = 'breachpoint-v1-';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L

export type Msg = { t: string; [k: string]: unknown };

/** Where the multiplayer build lives (the Claude preview blocks the connection). */
export const PLAY_URL = 'https://tmac1123.github.io/breachpoint/';

/** True on a page that can reach the matchmaking server (not the Claude preview). */
export function canNet(): boolean {
  const h = location.hostname;
  return h.endsWith('github.io') || h === 'localhost' || h === '127.0.0.1' || new URLSearchParams(location.search).has('peer');
}

/**
 * A relay for when two home networks can't reach each other directly (strict or "symmetric" NATs,
 * school and phone networks). Open Relay is a free public TURN service with time-limited logins
 * signed by a published shared secret, so it needs no account: login = expiry time, password =
 * HMAC-SHA1(secret, login). Most games still go direct; the relay is only the fallback.
 */
async function relay(): Promise<RTCIceServer[]> {
  try {
    const enc = new TextEncoder();
    const user = `${Math.floor(Date.now() / 1000) + 12 * 3600}:breachpoint`;
    const key = await crypto.subtle.importKey('raw', enc.encode('openrelayprojectsecret'), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(user)));
    const credential = btoa(String.fromCharCode(...sig));
    const host = 'staticauth.openrelay.metered.ca';
    return [{ urls: [`turn:${host}:80`, `turn:${host}:80?transport=tcp`, `turn:${host}:443`, `turns:${host}:443?transport=tcp`], username: user, credential }];
  } catch {
    return [];
  }
}

async function options(): Promise<PeerOptions> {
  const q = new URLSearchParams(location.search).get('peer');
  if (q) {
    // local signalling server for tests: ?peer=localhost:9000 (no STUN needed on one machine)
    const [host, port] = q.split(':');
    return { host, port: +(port || 9000), path: '/', secure: false, config: { iceServers: [] }, debug: 0 };
  }
  // ?ice=none|stun|relay narrows the connection paths, for testing what a network allows
  const ice = new URLSearchParams(location.search).get('ice');
  const stun: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }, { urls: 'stun:global.stun.twilio.com:3478' }];
  return {
    debug: ice ? 2 : 0,
    config: {
      iceServers: ice === 'none' ? [] : ice === 'stun' ? stun : [...stun, ...(await relay())],
      ...(ice === 'relay' ? { iceTransportPolicy: 'relay' as RTCIceTransportPolicy } : {}),
    },
  };
}

function friendlyError(e: unknown): string {
  const type = (e as { type?: string }).type ?? '';
  if (type === 'peer-unavailable') return 'No match with that code. Check the code and that the host is still in the lobby.';
  if (type === 'unavailable-id') return 'That room code is taken. Try hosting again.';
  if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed')
    return 'Can\u2019t reach the matchmaking server. This page may block it (the Claude preview does); use the GitHub Pages link.';
  if (type === 'browser-incompatible') return 'This browser doesn\u2019t support peer-to-peer connections.';
  return (e as Error)?.message || 'Connection failed.';
}

const makeCode = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');

export interface Remote { id: string; r: DataConnection | null; u: DataConnection | null; open: boolean }

/** The host side: owns the room code, accepts friends, sends to one or all. */
export class NetHost {
  code = '';
  private peer: Peer | null = null;
  clients = new Map<string, Remote>();
  onJoin: (id: string) => void = () => {};
  onLeave: (id: string) => void = () => {};
  onMsg: (id: string, m: Msg) => void = () => {};

  open(): Promise<string> {
    return options().then((opts) => new Promise((resolve, reject) => {
      const tryOpen = (left: number) => {
        const code = makeCode();
        const peer = new Peer(PREFIX + code, opts);
        const timer = setTimeout(() => { peer.destroy(); reject(new Error(friendlyError({ type: 'network' }))); }, 12000);
        peer.on('open', () => { clearTimeout(timer); this.peer = peer; this.code = code; resolve(code); });
        peer.on('error', (e) => {
          clearTimeout(timer);
          if ((e as { type?: string }).type === 'unavailable-id' && left > 0) { peer.destroy(); tryOpen(left - 1); return; }
          if (this.peer === peer) console.warn('host peer error', e); else { peer.destroy(); reject(new Error(friendlyError(e))); }
        });
        peer.on('disconnected', () => { if (this.peer === peer && !peer.destroyed) peer.reconnect(); }); // signalling only; games keep running
        peer.on('connection', (c) => this.accept(c));
      };
      tryOpen(3);
    }));
  }

  private accept(c: DataConnection) {
    const id = c.peer;
    let r = this.clients.get(id);
    if (!r) { r = { id, r: null, u: null, open: false }; this.clients.set(id, r); }
    const rem = r;
    if (c.label === 'u') rem.u = c; else rem.r = c;
    c.on('open', () => {
      if (c.label !== 'u' && !rem.open) { rem.open = true; this.onJoin(id); }
    });
    c.on('data', (d) => this.onMsg(id, d as Msg));
    const gone = () => {
      if (!this.clients.has(id)) return;
      this.clients.delete(id);
      rem.r?.close(); rem.u?.close();
      if (rem.open) this.onLeave(id);
    };
    c.on('close', gone);
    c.on('error', gone);
  }

  send(id: string, m: Msg, fast = false) {
    const r = this.clients.get(id);
    if (!r) return;
    const c = fast && r.u?.open ? r.u : r.r;
    if (c?.open) try { c.send(m); } catch { /* channel closing */ }
  }

  broadcast(m: Msg, fast = false, except?: string) { for (const id of this.clients.keys()) if (id !== except) this.send(id, m, fast); }

  kick(id: string) {
    const r = this.clients.get(id);
    if (!r) return;
    this.send(id, { t: 'kicked' });
    setTimeout(() => { r.r?.close(); r.u?.close(); }, 200);
  }

  close() {
    this.broadcast({ t: 'bye' });
    const p = this.peer;
    this.peer = null;
    setTimeout(() => p?.destroy(), 300);
    this.clients.clear();
  }
}

/** A friend's side: one host, two channels. */
export class NetClient {
  private peer: Peer | null = null;
  private r: DataConnection | null = null;
  private u: DataConnection | null = null;
  onMsg: (m: Msg) => void = () => {};
  onClose: (why: string) => void = () => {};
  private closed = false;

  join(code: string): Promise<void> {
    const id = PREFIX + code.trim().toUpperCase();
    return options().then((opts) => new Promise<void>((resolve, reject) => {
      const peer = new Peer(opts);
      this.peer = peer;
      let done = false;
      const fail = (e: unknown) => { if (done) return; done = true; peer.destroy(); reject(new Error(friendlyError(e))); };
      // a relayed connection can take a while to set up, so give it time before giving up
      let reached = false;
      const timer = setTimeout(() => fail({ message: reached
        ? 'Found the room but couldn\u2019t connect to the host\u2019s computer. A school, work or phone network may block games; try another network.'
        : 'The host didn\u2019t answer. Check the code, and that the host is still on the Play with friends tab.' }), 30000);
      peer.on('error', (e) => { if (!done) { clearTimeout(timer); fail(e); } else if ((e as { type?: string }).type === 'peer-unavailable') this.end('The host left.'); });
      peer.on('open', () => {
        reached = true;
        const r = peer.connect(id, { label: 'r', reliable: true, serialization: 'json' });
        const u = peer.connect(id, { label: 'u', reliable: false, serialization: 'json' });
        this.r = r; this.u = u;
        r.on('open', () => { clearTimeout(timer); done = true; resolve(); });
        for (const c of [r, u]) {
          c.on('data', (d) => this.onMsg(d as Msg));
          c.on('close', () => { if (c === r) this.end('Lost the connection to the host.'); });
          c.on('error', () => { if (c === r) this.end('Lost the connection to the host.'); });
        }
      });
    }));
  }

  private end(why: string) {
    if (this.closed) return;
    this.closed = true;
    this.onClose(why);
    this.peer?.destroy();
  }

  send(m: Msg, fast = false) {
    const c = fast && this.u?.open ? this.u : this.r;
    if (c?.open) try { c.send(m); } catch { /* closing */ }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.send({ t: 'bye' });
    setTimeout(() => this.peer?.destroy(), 200);
  }
}
