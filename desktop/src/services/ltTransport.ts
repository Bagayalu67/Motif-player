/**
 * 一起听（Listen Together）的实时传输层。
 *
 * 没有自建后端：用一个极简的 MQTT 3.1.1 over WebSocket 客户端（只用到 CONNECT / SUBSCRIBE /
 * PUBLISH QoS0 / PING），连公共 MQTT Broker 按「房间主题」收发 JSON 消息。
 * 房间码是随机的、主题里带版本前缀，不同房间互不干扰。
 */

export type LtConnStatus = 'connecting' | 'online' | 'offline';

const BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];

const enc = new TextEncoder();
const dec = new TextDecoder();

function encodeString(text: string): number[] {
  const bytes = Array.from(enc.encode(text));
  return [(bytes.length >> 8) & 0xff, bytes.length & 0xff, ...bytes];
}

function encodeRemaining(length: number): number[] {
  const out: number[] = [];
  let x = length;
  do {
    let digit = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) digit |= 0x80;
    out.push(digit);
  } while (x > 0);
  return out;
}

function packet(head: number, body: number[]): Uint8Array {
  return Uint8Array.from([head, ...encodeRemaining(body.length), ...body]);
}

function connectPacket(clientId: string): Uint8Array {
  const body = [
    ...encodeString('MQTT'),
    4, // protocol level 3.1.1
    0x02, // clean session
    0,
    30, // keepalive 30s
    ...encodeString(clientId),
  ];
  return packet(0x10, body);
}

function subscribePacket(pid: number, topic: string): Uint8Array {
  return packet(0x82, [(pid >> 8) & 0xff, pid & 0xff, ...encodeString(topic), 0]);
}

function publishPacket(topic: string, payload: string): Uint8Array {
  return packet(0x30, [...encodeString(topic), ...Array.from(enc.encode(payload))]);
}

export interface LtTransportOptions {
  clientId: string;
  /** 连接（或重连）成功、已自动补偿订阅之后触发 */
  onOnline?: () => void;
  onMessage: (topic: string, text: string) => void;
  onStatus: (status: LtConnStatus) => void;
}

export class LtTransport {
  private opts: LtTransportOptions;
  private ws: WebSocket | null = null;
  private buf = new Uint8Array(0);
  private brokerIdx = 0;
  private closed = false;
  private online = false;
  private topics = new Set<string>();
  private pid = 0;
  private pingTimer: number | null = null;
  private retryTimer: number | null = null;
  private connackTimer: number | null = null;

  constructor(opts: LtTransportOptions) {
    this.opts = opts;
  }

  start() {
    this.closed = false;
    this.open();
  }

  close() {
    this.closed = true;
    this.online = false;
    this.clearTimers();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      try {
        if (ws.readyState === WebSocket.OPEN) ws.send(packet(0xe0, []));
      } catch (e) {
        /* ignore */
      }
      try {
        ws.close();
      } catch (e) {
        /* ignore */
      }
    }
    this.buf = new Uint8Array(0);
  }

  subscribe(topic: string) {
    this.topics.add(topic);
    if (this.online) this.sendSubscribe(topic);
  }

  unsubscribe(topic: string) {
    this.topics.delete(topic);
  }

  publish(topic: string, payload: string) {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN || !this.online) return;
    try {
      ws.send(publishPacket(topic, payload));
    } catch (e) {
      /* ignore */
    }
  }

  private clearTimers() {
    if (this.pingTimer) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.retryTimer) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.connackTimer) {
      window.clearTimeout(this.connackTimer);
      this.connackTimer = null;
    }
  }

  private sendSubscribe(topic: string) {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const id = (++this.pid) & 0xffff || 1;
    try {
      ws.send(subscribePacket(id, topic));
    } catch (e) {
      /* ignore */
    }
  }

  private scheduleRetry() {
    if (this.closed || this.retryTimer) return;
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      this.open();
    }, 1200);
  }

  private failCurrent() {
    const ws = this.ws;
    this.ws = null;
    this.online = false;
    if (this.connackTimer) {
      window.clearTimeout(this.connackTimer);
      this.connackTimer = null;
    }
    if (this.pingTimer) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (ws) {
      try {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        ws.close();
      } catch (e) {
        /* ignore */
      }
    }
    this.buf = new Uint8Array(0);
    this.brokerIdx = (this.brokerIdx + 1) % BROKERS.length;
    this.opts.onStatus('offline');
    this.scheduleRetry();
  }

  private open() {
    if (this.closed || this.ws) return;
    const url = BROKERS[this.brokerIdx % BROKERS.length];
    this.opts.onStatus('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(url, 'mqtt');
    } catch (e) {
      this.failCurrent();
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.buf = new Uint8Array(0);
    this.connackTimer = window.setTimeout(() => {
      if (this.ws === ws && !this.online) this.failCurrent();
    }, 7000);

    ws.onopen = () => {
      if (this.ws !== ws) return;
      try {
        ws.send(connectPacket(this.opts.clientId));
      } catch (e) {
        this.failCurrent();
      }
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      const data = ev.data;
      if (!(data instanceof ArrayBuffer)) return;
      this.consume(new Uint8Array(data));
    };
    ws.onerror = () => {
      if (this.ws !== ws) return;
      /* onclose 会接着触发，统一在那里重试 */
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      if (!this.closed) this.failCurrent();
    };
  }

  private handlePacket(type: number, body: Uint8Array) {
    // CONNACK
    if (type === 2) {
      if (body.length >= 2 && body[1] === 0) {
        if (this.connackTimer) {
          window.clearTimeout(this.connackTimer);
          this.connackTimer = null;
        }
        this.online = true;
        this.opts.onStatus('online');
        for (const t of this.topics) this.sendSubscribe(t);
        this.pingTimer = window.setInterval(() => {
          const ws = this.ws;
          if (ws && ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(packet(0xc0, []));
            } catch (e) {
              /* ignore */
            }
          }
        }, 20000);
        try {
          this.opts.onOnline?.();
        } catch (e) {
          /* ignore */
        }
      } else {
        this.failCurrent();
      }
      return;
    }
    // PUBLISH（只订阅 QoS0，这里只处理 qos 0）
    if (type === 3 && body.length >= 2) {
      const tlen = (body[0] << 8) | body[1];
      if (body.length < 2 + tlen) return;
      const topic = dec.decode(body.slice(2, 2 + tlen));
      const text = dec.decode(body.slice(2 + tlen));
      try {
        this.opts.onMessage(topic, text);
      } catch (e) {
        /* ignore */
      }
    }
  }

  private consume(chunk: Uint8Array) {
    const merged = new Uint8Array(this.buf.length + chunk.length);
    merged.set(this.buf, 0);
    merged.set(chunk, this.buf.length);
    this.buf = merged;
    let offset = 0;
    while (offset + 2 <= this.buf.length) {
      const head = this.buf[offset];
      const type = head >> 4;
      let multiplier = 1;
      let value = 0;
      let pos = offset + 1;
      let complete = false;
      let ok = true;
      while (pos < this.buf.length) {
        const byte = this.buf[pos++];
        value += (byte & 0x7f) * multiplier;
        if (multiplier > 128 * 128 * 128) {
          ok = false;
          break;
        }
        if ((byte & 0x80) === 0) {
          complete = true;
          break;
        }
        multiplier *= 128;
      }
      if (!ok) {
        this.buf = new Uint8Array(0);
        return;
      }
      if (!complete || pos + value > this.buf.length) break;
      const body = this.buf.slice(pos, pos + value);
      offset = pos + value;
      this.handlePacket(type, body);
    }
    if (offset > 0) this.buf = this.buf.slice(offset);
  }
}
