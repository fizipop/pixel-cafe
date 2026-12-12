// The name other players see for a logged-in account. The login username is a credential and never appears in the game:
// not in chat, not over a head, not on a board, not in Pixelgram. This is a stable, anonymous name derived from the private account id,
// so the same account is always the same alias, and the alias says nothing about the username.
import { createHash } from "node:crypto";

const ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ"; // no 0/O/1/I/L lookalikes
export function aliasOf(accountId: string): string {
  const h = createHash("sha256").update(`pixelcafe.alias.v1:${accountId}`).digest();
  let s = "";
  for (let i = 0; i < 4; i++) s += ALPHABET[h[i] % ALPHABET.length];
  return `Anon-${s}`;
}
