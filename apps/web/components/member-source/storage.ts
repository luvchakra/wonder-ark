/**
 * ARK-84: where a visitor came from, held in this browser tab only until they join. Storage can be
 * switched off in the browser; then nothing is held and a new member counts as "unknown".
 */
export const MEMBER_SOURCE_STORAGE_KEY = "wonderark:member-source";

/** Left once the source has been sent, so a later page in this tab doesn't note a new one. */
const SENT = "sent";

function read(): string | null {
  try {
    return sessionStorage.getItem(MEMBER_SOURCE_STORAGE_KEY);
  } catch {
    return SENT;
  }
}

function write(value: string): void {
  try {
    sessionStorage.setItem(MEMBER_SOURCE_STORAGE_KEY, value);
  } catch {
    // Storage is off or full.
  }
}

/** What is waiting to be sent, or null. */
export function heldMemberSource(): string | null {
  const value = read();
  return value === SENT ? null : value;
}

/** Holds it unless this tab already has one. */
export function holdMemberSource(value: object): void {
  if (read() === null) write(JSON.stringify(value));
}

export function markMemberSourceSent(): void {
  if (heldMemberSource()) write(SENT);
}
