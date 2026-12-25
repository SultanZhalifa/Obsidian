"use server";

import { createTicket, ticketSecret } from "@obsidian/core/ticket";
import { getCurrentUser } from "@/lib/auth";
import { assertSameOrigin } from "@/lib/security";

/** A one-minute ticket that lets the gateway send this user their own alerts. */
export async function gatewayTicketAction(): Promise<string | null> {
  await assertSameOrigin();
  const user = await getCurrentUser();
  const secret = ticketSecret();
  return user && secret ? createTicket(user.id, secret) : null;
}
