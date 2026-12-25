import { describe, expect, it } from "vitest";
import { TICKET_TTL_MS, createTicket, ticketSecret, verifyTicket } from "./ticket.js";

const secret = "s".repeat(32);

describe("gateway tickets", () => {
  it("round-trips the user id", () => {
    expect(verifyTicket(createTicket("user-1", secret, 0), secret, 1)).toBe("user-1");
  });

  it("rejects another user's id on a valid signature", () => {
    const forged = createTicket("user-1", secret, 0).replace("user-1", "user-2");
    expect(verifyTicket(forged, secret, 1)).toBeNull();
  });

  it("rejects an expired ticket, a different secret and junk", () => {
    const ticket = createTicket("user-1", secret, 0);
    expect(verifyTicket(ticket, secret, TICKET_TTL_MS)).toBeNull();
    expect(verifyTicket(ticket, "x".repeat(32), 1)).toBeNull();
    expect(verifyTicket("a.b", secret, 1)).toBeNull();
  });

  it("treats a short secret as no secret", () => {
    expect(ticketSecret("short")).toBeNull();
    expect(ticketSecret(secret)).toBe(secret);
  });
});
