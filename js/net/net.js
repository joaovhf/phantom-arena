// Rede presencial. O aparelho anfitrião é a autoridade; os demais conectam nele.
// 1ª opção: WebRTC (PeerJS só para sinalização; os dados vão direto entre os aparelhos na mesma rede).
// 2ª opção: relay MQTT/WSS público com conteúdo cifrado (AES-GCM, chave derivada do código da sala).
// Somente dados de partida trafegam aqui. Nenhuma imagem da câmera.
const PREFIX = 'phantom-arena-rc1-';
const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = () => [...crypto.getRandomValues(new Uint8Array(6))].map(b => ALPH[b % 32]).join('');
export const cleanCode = s => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
const uid = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
const wait = ms => new Promise(r => setTimeout(r, ms));
const scripts = {};
const loadScript = src => scripts[src] ||= new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = new URL('../../' + src, import.meta.url); s.onload = ok;
  s.onerror = () => { delete scripts[src]; no(new Error('Falha ao carregar ' + src)); };
  document.head.append(s);
});
const params = new URLSearchParams(location.search);
if (params.get('broker') && location.hostname === 'localhost') BROKERS.splice(0, 9, params.get('broker')); // somente testes
// ?net=bc (abas do mesmo navegador, só testes) | rtc | mqtt
const FORCE = params.get('net');
const peerOpts = () => {
  const o = { debug: 0 };
  if (params.get('peer') && location.hostname === 'localhost') { const [h, p] = params.get('peer').split(':'); Object.assign(o, { host: h, port: +p, path: '/', secure: false }); }
  return o;
};

/* ---------- mensagens grandes em pedaços ---------- */
const LIM = 12000;
function pack(msg) {
  const s = JSON.stringify(msg);
  if (s.length <= LIM) return [msg];
  const n = Math.ceil(s.length / LIM), id = uid();
  return Array.from({ length: n }, (_, i) => ({ k: '#', id, i, n, d: s.slice(i * LIM, (i + 1) * LIM) }));
}
function unpacker(cb) {
  const parts = new Map();
  return m => {
    if (!m || typeof m !== 'object') return;
    if (m.k !== '#') return cb(m);
    if (!Number.isInteger(m.n) || m.n < 1 || m.n > 63 || !Number.isInteger(m.i) || m.i < 0 || m.i >= m.n || typeof m.d !== 'string' || m.d.length > LIM || typeof m.id !== 'string' || m.id.length > 32) return;
    let p = parts.get(m.id);
    if (!p) { if (parts.size > 8) parts.clear(); parts.set(m.id, p = { a: new Array(m.n), n: m.n, c: 0 }); }
    if (p.n !== m.n) return;
    if (p.a[m.i] === undefined) { p.a[m.i] = m.d; p.c++; }
    if (p.c === m.n) { parts.delete(m.id); try { cb(JSON.parse(p.a.join(''))); } catch { } }
  };
}

/* ---------- cripto do relay ---------- */
async function roomKeys(code) {
  const e = new TextEncoder(), base = await crypto.subtle.importKey('raw', e.encode('PA1' + code), 'PBKDF2', false, ['deriveBits', 'deriveKey']);
  const salt = e.encode('phantom-arena'), kd = { name: 'PBKDF2', hash: 'SHA-256', iterations: 120000 };
  const key = await crypto.subtle.deriveKey({ ...kd, salt }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const bits = await crypto.subtle.deriveBits({ ...kd, salt: e.encode('phantom-topic') }, base, 128);
  return { key, topic: 'pa1/' + [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('') };
}
async function seal(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
  const o = new Uint8Array(12 + c.length); o.set(iv); o.set(c, 12); return o;
}
async function open(key, buf) {
  try {
    const u = new Uint8Array(buf);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, key, u.slice(12))));
  } catch { return null; }
}
const chain = () => { let p = Promise.resolve(); return f => (p = p.then(f, f)); };

/* ================= ANFITRIÃO ================= */
export class HostNet {
  constructor() { this.conns = new Map(); this.onJoin = this.onLeave = this.onMessage = () => { }; this.status = {}; }
  async open() {
    this.code = newCode();
    const jobs = [];
    if (FORCE === 'bc') jobs.push(this._bc());
    else {
      if (FORCE !== 'mqtt') jobs.push(this._rtc());
      if (FORCE !== 'rtc') jobs.push(this._mqtt());
    }
    const r = await Promise.allSettled(jobs.map(j => Promise.race([j, wait(12000).then(() => { throw new Error('tempo esgotado'); })])));
    if (!r.some(x => x.status === 'fulfilled')) { this.close(); throw new Error('Sem conexão com o serviço de salas. Verifique a internet.'); }
    this._hb = setInterval(() => {
      const now = performance.now();
      for (const [id, c] of this.conns) if (now - c.last > 9000) this._drop(id);
    }, 1000);
    return this.code;
  }
  _add(id, via, sendRaw, closeRaw) {
    const old = this.conns.get(id);
    if (old) { old.sendRaw = sendRaw; old.closeRaw = closeRaw; return old; }
    if (this.conns.size >= 24) return null;
    const c = { id, via, last: performance.now(), sendRaw, closeRaw };
    c.recv = unpacker(m => {
      c.last = performance.now();
      if (m.k === 'ping') { const o = { k: 'pong', ts: m.ts }; if (m.u && c.u) { c.uT = c.last; if (c.u.open) c.u.send({ ...o, u: 1 }); } else this.send(id, o); return; }
      this.onMessage(id, m);
    });
    this.conns.set(id, c); this.onJoin(id, via); return c;
  }
  _drop(id) { const c = this.conns.get(id); if (!c) return; this.conns.delete(id); try { c.closeRaw?.(); } catch { } this.onLeave(id); }
  drop(id) { this._drop(id); }
  async _rtc() {
    await loadScript('vendor/peerjs.min.js');
    await new Promise((ok, no) => {
      const p = this.peer = new Peer(PREFIX + this.code, peerOpts());
      p.on('open', () => { this.status.rtc = true; ok(); });
      p.on('error', e => { if (!this.status.rtc) no(e); });
      p.on('disconnected', () => { if (!this.closed) setTimeout(() => { try { if (!p.destroyed) p.reconnect(); } catch { } }, 1500); });
      p.on('connection', dc => {
        const id = 'r:' + dc.peer;
        dc.on('open', () => {
          const c = this._add(id, 'WebRTC', null, null); if (!c) return dc.close();
          if (dc.label === 'u') c.u = dc; else c.r = dc;
          c.sendRaw = (m, rel) => {
            const d = !rel && c.u?.open && performance.now() - (c.uT || -1e9) < 2600 ? c.u : c.r; // o canal rápido só vale enquanto prova que entrega
            if (d?.open && (rel || (d.dataChannel?.bufferedAmount || 0) < 65536)) d.send(m);
          };
          c.closeRaw = () => { c.r?.close(); c.u?.close(); };
        });
        dc.on('data', m => this.conns.get(id)?.recv(m));
        dc.on('close', () => { if (dc.label !== 'u') this._drop(id); });
      });
    });
  }
  async _mqtt() {
    if (!crypto.subtle) throw new Error('sem cripto');
    await loadScript('vendor/mqtt.min.js');
    const { key, topic } = await roomKeys(this.code);
    this.mq = [];
    await Promise.any(BROKERS.map(url => new Promise((ok, no) => {
      const cl = mqtt.connect(url, { clientId: 'pa' + uid(), clean: true, reconnectPeriod: 3000, connectTimeout: 9000 });
      this.mq.push(cl);
      const q = chain(), rq = chain();
      cl.on('connect', () => cl.subscribe(topic + '/h', e => e ? no(e) : (this.status.mqtt = true, ok())));
      cl.on('error', no);
      cl.on('message', (_, buf) => rq(async () => {
        const o = await open(key, buf); if (!o?.f || this.closed) return;
        const id = 'm:' + o.f;
        const c = this.conns.get(id) || this._add(id, 'Relay', (m) => q(async () => { cl.publish(topic + '/c/' + o.f, await seal(key, m)); }), null);
        c?.recv(o.m);
      }));
    })));
  }
  async _bc() {
    const ch = this.bc = new BroadcastChannel(PREFIX + this.code);
    ch.onmessage = ({ data: o }) => {
      if (o.to !== 'h') return;
      const id = 'b:' + o.f;
      const c = this.conns.get(id) || this._add(id, 'Local', m => ch.postMessage({ to: o.f, m }), null);
      c?.recv(o.m);
    };
    this.status.bc = true;
  }
  send(id, msg, rel = true) { const c = this.conns.get(id); if (c?.sendRaw) for (const m of pack(msg)) c.sendRaw(m, rel); }
  broadcast(msg, rel = true) { for (const id of this.conns.keys()) this.send(id, msg, rel); }
  get relayInUse() { return [...this.conns.values()].some(c => c.via === 'Relay'); }
  close() {
    this.closed = true; clearInterval(this._hb);
    for (const c of this.conns.values()) try { c.closeRaw?.(); } catch { }
    this.conns.clear(); this.peer?.destroy(); this.mq?.forEach(c => c.end(true)); this.bc?.close();
  }
}

/* ================= CONVIDADO ================= */
export class ClientNet {
  constructor(code) { this.code = cleanCode(code); this.onMessage = this.onState = () => { }; this.rtt = 0; this.via = ''; this.cid = uid(); }
  async connect() {
    const order = FORCE ? [FORCE] : ['rtc', 'mqtt'];
    let err;
    for (const t of order) {
      if (this.closed) return;
      try { await this['_' + t](); this._alive(); return this.via; } catch (e) { err = e; this._tear(); }
    }
    throw new Error(err?.type === 'peer-unavailable' || err?.message === 'sala' ? 'Sala não encontrada. Confira o código.' : 'Não foi possível conectar ao anfitrião. Use a mesma rede Wi‑Fi nos aparelhos.');
  }
  _recv() { return unpacker(m => { this.last = performance.now(); if (m.k === 'pong') { if (m.u) this.uT = this.last; else this.rtt = performance.now() - m.ts; return; } this.onMessage(m); }); }
  _alive() {
    this.last = performance.now(); this.up = true; this.onState('on');
    clearInterval(this._hb);
    this._hb = setInterval(() => {
      if (performance.now() - this.last > 6000) return this._lost();
      this.send({ k: 'ping', ts: performance.now() }); this._pingU?.();
    }, 1000); this._pingU?.();
  }
  async _lost() {
    if (!this.up || this.closed) return;
    this.up = false; clearInterval(this._hb); this._tear(); this.onState('lost');
    const t0 = performance.now();
    while (!this.closed && performance.now() - t0 < 60000) {
      try { await this.connect(); return; } catch { await wait(1500); }
    }
    if (!this.closed) { this.closed = true; this.onState('dead'); }
  }
  _tear() { this._raw = this._pingU = null; try { this.peer?.destroy(); } catch { } try { this.mq?.end(true); } catch { } try { this.bc?.close(); } catch { } this.peer = this.mq = this.bc = null; }
  async _rtc() {
    await loadScript('vendor/peerjs.min.js');
    const recv = this._recv();
    await new Promise((ok, no) => {
      const to = setTimeout(() => no(new Error('tempo')), 11000);
      const p = this.peer = new Peer(peerOpts());
      p.on('error', e => { clearTimeout(to); no(e); });
      p.on('open', () => {
        const r = p.connect(PREFIX + this.code, { reliable: true, serialization: 'json', label: 'r' });
        const u = p.connect(PREFIX + this.code, { reliable: false, serialization: 'json', label: 'u' });
        r.on('open', () => {
          clearTimeout(to); this.via = 'WebRTC';
          this._pingU = () => { if (u.open) u.send({ k: 'ping', u: 1, ts: performance.now() }); }; this.uT = -1e9;
          this._raw = (m, rel) => { const d = !rel && u.open && performance.now() - this.uT < 2600 ? u : r; if (d.open && (rel || (d.dataChannel?.bufferedAmount || 0) < 65536)) d.send(m); };
          ok();
        });
        r.on('data', recv); u.on('data', recv);
        r.on('close', () => { if (this.peer === p) this._lost(); });
      });
    });
  }
  async _mqtt() {
    if (!crypto.subtle) throw new Error('sem cripto');
    await loadScript('vendor/mqtt.min.js');
    const { key, topic } = await roomKeys(this.code);
    let err = new Error('relay');
    for (const url of BROKERS) {
      try {
        await new Promise((ok, no) => {
          const to = setTimeout(() => no(new Error('sala')), 7000);
          const cl = this.mq = mqtt.connect(url, { clientId: 'pa' + uid(), clean: true, reconnectPeriod: 0, connectTimeout: 6000 });
          const q = chain(), rq = chain(), recv = this._recv();
          const raw = m => q(async () => { cl.publish(topic + '/h', await seal(key, { f: this.cid, m })); });
          cl.on('error', no); cl.on('close', () => { if (this.mq === cl && this.up) this._lost(); });
          cl.on('connect', () => cl.subscribe(topic + '/c/' + this.cid, () => raw({ k: 'ping', ts: performance.now() })));
          cl.on('message', (_, b) => rq(async () => {
            const m = await open(key, b); if (!m) return;
            if (!this._raw) { clearTimeout(to); this._raw = raw; this.via = 'Relay'; ok(); }
            recv(m);
          }));
        });
        return;
      } catch (e) { err = e; const m = this.mq; this.mq = null; m?.end(true); }
    }
    throw err;
  }
  async _bc() {
    const recv = this._recv();
    await new Promise((ok, no) => {
      const ch = this.bc = new BroadcastChannel(PREFIX + this.code), to = setTimeout(() => no(new Error('sala')), 2500);
      this._raw = m => ch.postMessage({ to: 'h', f: this.cid, m });
      ch.onmessage = ({ data: o }) => { if (o.to !== this.cid) return; clearTimeout(to); this.via = 'Local'; ok(); recv(o.m); };
      this._raw({ k: 'ping', ts: performance.now() });
    });
  }
  send(msg, rel = true) { if (this._raw) for (const m of pack(msg)) this._raw(m, rel); }
  close() { this.closed = true; this.up = false; clearInterval(this._hb); this._tear(); }
}
