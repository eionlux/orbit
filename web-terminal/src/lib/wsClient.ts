/**
 * OKX public WebSocket client via same-origin relay `/okx-ws/v5/public`.
 * Auto-reconnects, sends "ping" heartbeats (OKX replies "pong"), ref-counts subscriptions
 * and reports connection state so callers can fall back to REST polling when needed.
 */

type MsgHandler = (arg: Record<string, unknown>, data: any[]) => void;
type ConnHandler = (connected: boolean) => void;

const keyOf = (channel: string, instId: string) => `${channel}|${instId}`;

class OkxPublicWs {
  private ws: WebSocket | null = null;
  private handlers = new Map<string, Set<MsgHandler>>();
  private connListeners = new Set<ConnHandler>();
  private connected = false;
  private connecting = false;
  private retryDelay = 1000;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private explicitlyClosed = false;

  private url(): string {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}/okx-ws/v5/public`;
  }

  isConnected(): boolean {
    return this.connected;
  }

  onConnectionChange(cb: ConnHandler): () => void {
    this.connListeners.add(cb);
    cb(this.connected);
    return () => this.connListeners.delete(cb);
  }

  private emitConn(state: boolean) {
    if (this.connected !== state) {
      this.connected = state;
      this.connListeners.forEach((cb) => cb(state));
    }
  }

  private ensureConnect() {
    if (this.explicitlyClosed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    if (this.connecting) return;
    this.connecting = true;
    try {
      const ws = new WebSocket(this.url());
      this.ws = ws;

      ws.onopen = () => {
        this.connecting = false;
        this.retryDelay = 1000;
        this.emitConn(true);
        const args: Array<Record<string, string>> = [];
        for (const key of this.handlers.keys()) {
          if (!this.handlers.get(key) || this.handlers.get(key)!.size === 0) continue;
          const sep = key.indexOf('|');
          args.push({ channel: key.slice(0, sep), instId: key.slice(sep + 1) });
        }
        // OKX recommends max ~30 args per subscribe frame
        for (let i = 0; i < args.length; i += 20) {
          ws.send(JSON.stringify({ op: 'subscribe', args: args.slice(i, i + 20) }));
        }
        this.startPing();
      };

      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string') return;
        if (ev.data === 'pong') return;
        try {
          const msg = JSON.parse(ev.data);
          if (!msg || !msg.arg || !Array.isArray(msg.data)) return;
          const ch = String(msg.arg.channel || '');
          const instId = String(msg.arg.instId || '');
          if (!instId) return; // books5/trades always have instId on OKX v5
          const hset = this.handlers.get(keyOf(ch, instId));
          if (hset) {
            hset.forEach((fn) => {
              try { fn(msg.arg, msg.data); } catch { /* listener errors isolated */ }
            });
          }
        } catch { /* ignore malformed frame */ }
      };

      ws.onclose = () => {
        this.connecting = false;
        this.stopPing();
        this.emitConn(false);
        this.scheduleReconnect();
      };

      ws.onerror = () => {
        try { ws.close(); } catch { /* noop */ }
      };
    } catch {
      this.connecting = false;
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.explicitlyClosed) return;
    if (this.reconnectTimer !== null) return;
    if (this.handlers.size === 0) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.retryDelay = Math.min(15000, this.retryDelay * 1.6);
      this.ensureConnect();
    }, this.retryDelay);
  }

  private startPing() {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try { this.ws.send('ping'); } catch { /* noop */ }
      }
    }, 20000);
  }

  private stopPing() {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  subscribe(channel: string, instId: string, cb: MsgHandler): () => void {
    const key = keyOf(channel, instId);
    let set = this.handlers.get(key);
    if (!set) {
      set = new Set();
      this.handlers.set(key, set);
    }
    const wasEmpty = set.size === 0;
    set.add(cb);
    this.ensureConnect();

    if (this.ws && this.ws.readyState === WebSocket.OPEN && wasEmpty) {
      this.ws.send(JSON.stringify({ op: 'subscribe', args: [{ channel, instId }] }));
    }

    return () => {
      const cur = this.handlers.get(key);
      if (!cur) return;
      cur.delete(cb);
      if (cur.size === 0) {
        this.handlers.delete(key);
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          try {
            this.ws.send(JSON.stringify({ op: 'unsubscribe', args: [{ channel, instId }] }));
          } catch { /* noop */ }
        }
      }
    };
  }
}

export const okxWs = new OkxPublicWs();
