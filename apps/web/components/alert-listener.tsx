"use client";

import { useEffect, useRef } from "react";
import type { ServerMessage } from "@obsidian/core";
import { getGatewayClient } from "@/lib/ws-client";
import { useToast } from "./toast";
import { prettySymbol, formatPrice } from "@/lib/format";

const KIND_LABEL: Record<string, string> = {
  price_above: "rose above",
  price_below: "fell below",
  rsi_above: "RSI rose above",
  rsi_below: "RSI fell below",
};

async function fetchTicket(): Promise<string | null> {
  const res = await fetch("/api/gateway-ticket", { cache: "no-store" });
  if (!res.ok) return null;
  const { ticket } = (await res.json()) as { ticket: string | null };
  return ticket;
}

/**
 * Shows the signed-in user's triggered alerts as toasts. The gateway only sends
 * a user their own alerts. Mounted once in the app shell. The trigger is also
 * persisted server-side, so a user offline at trigger time still sees it in
 * their alert log on next load.
 */
export function AlertListener() {
  const { push } = useToast();
  const seen = useRef(new Set<string>());

  useEffect(() => {
    const client = getGatewayClient();
    client.setTicketSource(fetchTicket);
    return client.addListener((msg: ServerMessage) => {
      if (msg.type !== "alert") return;
      if (seen.current.has(msg.alertId)) return;
      seen.current.add(msg.alertId);

      const verb = KIND_LABEL[msg.kind] ?? "triggered";
      const isRsi = msg.kind.startsWith("rsi_");
      push({
        kind: "info",
        title: `Alert · ${prettySymbol(msg.symbol)}`,
        body: isRsi
          ? `${verb} ${msg.threshold} (now ${msg.value.toFixed(1)})`
          : `Price ${verb} ${formatPrice(msg.threshold)} (now ${formatPrice(msg.value)})`,
      });
    });
  }, [push]);

  return null;
}
