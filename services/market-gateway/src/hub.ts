import { WebSocketServer, WebSocket } from "ws";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import {
  clientMessageSchema,
  type ServerMessage,
  type Timeframe,
} from "@obsidian/core";
import { verifyTicket } from "@obsidian/core/ticket";
import { config } from "./config.js";
import { logger } from "./logger.js";

/** Client messages are tiny; anything larger is not from our app. */
const MAX_MESSAGE_BYTES = 4 * 1024;
/** Each new symbol opens upstream streams and a backfill, so cap them per client. */
const MAX_SUBSCRIPTIONS = 40;
const MAX_CLIENTS = 1000;

interface Subscription {
  symbol: string; // lowercase
  timeframe: Timeframe;
}

interface Client {
  socket: WebSocket;
  subs: Set<string>; // `${symbol}:${timeframe}`
  alive: boolean;
  /** Set once the client has sent a valid ticket. */
  userId: string | null;
}

function subKey(symbol: string, tf: Timeframe): string {
  return `${symbol.toLowerCase()}:${tf}`;
}

/**
 * Our own WebSocket fan-out hub. Browsers connect here (not to Binance) and
 * subscribe to per-symbol topics. The hub routes gateway-produced messages to
 * the clients that asked for them. Ticker, depth and trade messages are routed
 * by symbol; kline and indicator messages by symbol+timeframe.
 */
export interface HubHooks {
  /** Called when the first client starts following a symbol. */
  onSymbolNeeded?(symbol: string): void;
  /** Called when the last client stops following a symbol. */
  onSymbolIdle?(symbol: string): void;
}

export class Hub {
  private wss: WebSocketServer;
  private clients = new Set<Client>();
  private heartbeat: NodeJS.Timeout;
  /** Reference count of clients following each symbol (lowercase). */
  private symbolRefs = new Map<string, number>();
  private hooks: HubHooks;

  constructor(path: string, hooks: HubHooks = {}) {
    this.wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
    this.path = path;
    this.hooks = hooks;

    this.wss.on("connection", (socket: WebSocket) => {
      const client: Client = { socket, subs: new Set(), alive: true, userId: null };
      this.clients.add(client);
      logger.info({ clients: this.clients.size }, "client connected");

      socket.on("pong", () => {
        client.alive = true;
      });

      socket.on("message", (data) => this.onClientMessage(client, data.toString()));

      socket.on("close", () => {
        // Release every symbol this client was following.
        for (const sym of this.clientSymbols(client)) this.releaseSymbol(sym);
        this.clients.delete(client);
        logger.info({ clients: this.clients.size }, "client disconnected");
      });

      socket.on("error", () => {
        this.clients.delete(client);
      });
    });

    // Detect and drop dead clients.
    this.heartbeat = setInterval(() => {
      for (const client of this.clients) {
        if (!client.alive) {
          client.socket.terminate();
          this.clients.delete(client);
          continue;
        }
        client.alive = false;
        if (client.socket.readyState === WebSocket.OPEN) client.socket.ping();
      }
    }, 30_000);
  }

  readonly path: string;

  /** Upgrade an HTTP request onto the WS server if the path matches. */
  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== this.path) {
      socket.destroy();
      return;
    }
    const { allowedOrigins } = config;
    const originOk =
      allowedOrigins.length === 0 || allowedOrigins.includes(req.headers.origin ?? "");
    if (!originOk || this.clients.size >= MAX_CLIENTS) {
      socket.end(`HTTP/1.1 ${originOk ? "503 Service Unavailable" : "403 Forbidden"}\r\n\r\n`);
      return;
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this.wss.emit("connection", ws, req);
    });
  }

  private onClientMessage(client: Client, raw: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    const result = clientMessageSchema.safeParse(parsed);
    if (!result.success) return;
    const msg = result.data;

    if (msg.type === "ping") {
      this.send(client, { type: "pong" });
      return;
    }
    if (msg.type === "auth") {
      client.userId = config.ticketSecret
        ? verifyTicket(msg.ticket, config.ticketSecret)
        : null;
      return;
    }
    const sym = msg.symbol.toLowerCase();
    const key = subKey(msg.symbol, msg.timeframe as Timeframe);

    if (msg.type === "subscribe") {
      if (client.subs.size >= MAX_SUBSCRIPTIONS && !client.subs.has(key)) return;
      const hadSymbol = this.clientHasSymbol(client, sym);
      client.subs.add(key);
      // Only acquire the symbol once per client (across all its timeframes).
      if (!hadSymbol) this.acquireSymbol(sym);
    } else {
      client.subs.delete(key);
      if (!this.clientHasSymbol(client, sym)) this.releaseSymbol(sym);
    }
  }

  /** Distinct lowercase symbols this client currently follows. */
  private clientSymbols(client: Client): Set<string> {
    const out = new Set<string>();
    for (const sub of client.subs) {
      const sym = sub.split(":")[0];
      if (sym) out.add(sym);
    }
    return out;
  }

  private clientHasSymbol(client: Client, sym: string): boolean {
    const prefix = `${sym}:`;
    for (const sub of client.subs) if (sub.startsWith(prefix)) return true;
    return false;
  }

  /** Increment a symbol's ref-count; fire onSymbolNeeded on the first ref. */
  private acquireSymbol(sym: string): void {
    const next = (this.symbolRefs.get(sym) ?? 0) + 1;
    this.symbolRefs.set(sym, next);
    if (next === 1) this.hooks.onSymbolNeeded?.(sym);
  }

  /** Decrement a symbol's ref-count; fire onSymbolIdle when it hits zero. */
  private releaseSymbol(sym: string): void {
    const next = (this.symbolRefs.get(sym) ?? 1) - 1;
    if (next <= 0) {
      this.symbolRefs.delete(sym);
      this.hooks.onSymbolIdle?.(sym);
    } else {
      this.symbolRefs.set(sym, next);
    }
  }

  private send(client: Client, message: ServerMessage): void {
    if (client.socket.readyState !== WebSocket.OPEN) return;
    client.socket.send(JSON.stringify(message));
  }

  /** Broadcast a message to clients subscribed to any timeframe of `symbol`. */
  broadcastSymbol(symbol: string, message: ServerMessage): void {
    const prefix = `${symbol.toLowerCase()}:`;
    for (const client of this.clients) {
      for (const sub of client.subs) {
        if (sub.startsWith(prefix)) {
          this.send(client, message);
          break;
        }
      }
    }
  }

  /** Broadcast to clients subscribed to a specific symbol+timeframe. */
  broadcastSymbolTimeframe(
    symbol: string,
    timeframe: Timeframe,
    message: ServerMessage,
  ): void {
    const key = subKey(symbol, timeframe);
    for (const client of this.clients) {
      if (client.subs.has(key)) this.send(client, message);
    }
  }

  /** Send to every open connection of one signed-in user, and nobody else. */
  sendToUser(userId: string, message: ServerMessage): void {
    for (const client of this.clients) {
      if (client.userId === userId) this.send(client, message);
    }
  }

  clientCount(): number {
    return this.clients.size;
  }

  close(): void {
    clearInterval(this.heartbeat);
    this.wss.close();
  }
}
