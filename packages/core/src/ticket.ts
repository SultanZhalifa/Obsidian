import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Short-lived tickets that tell the market gateway who is on a WebSocket.
 *
 * The session cookie can't be used for this because the gateway may run on
 * another host. The web app signs a ticket for the signed-in user, the browser
 * passes it on, and the gateway checks it with the same SESSION_SECRET.
 *
 * Server-only: this file uses node:crypto, so it is not exported from index.ts.
 */
export const TICKET_TTL_MS = 60_000;

const MIN_SECRET_LENGTH = 32;

/** The shared secret, or null when it is missing or too short to be safe. */
export function ticketSecret(value = process.env.SESSION_SECRET): string | null {
  return value && value.length >= MIN_SECRET_LENGTH ? value : null;
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(`ws-ticket:${payload}`).digest("base64url");
}

export function createTicket(userId: string, secret: string, now = Date.now()): string {
  const payload = `${userId}.${now + TICKET_TTL_MS}`;
  return `${payload}.${sign(payload, secret)}`;
}

/** Returns the user id, or null if the ticket is malformed, forged or expired. */
export function verifyTicket(
  ticket: string,
  secret: string,
  now = Date.now(),
): string | null {
  const [userId, expires, signature, ...rest] = ticket.split(".");
  if (!userId || !expires || !signature || rest.length > 0) return null;

  const expected = Buffer.from(sign(`${userId}.${expires}`, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;

  return now < Number(expires) ? userId : null;
}
