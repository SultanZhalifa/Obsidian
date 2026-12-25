import { NextResponse } from "next/server";
import { createTicket, ticketSecret } from "@obsidian/core/ticket";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * A one-minute ticket that lets the gateway send this user their own alerts.
 *
 * This is a route rather than a Server Action because Next.js runs actions one
 * at a time, so fetching a ticket would hold up whatever the user clicks next.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const secret = ticketSecret();
  return NextResponse.json(
    { ticket: secret ? createTicket(user.id, secret) : null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
