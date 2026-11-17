// The one switch that lets a notification leave this process.
//
// Every outbound sender asks this gate first and stops when it says no: a test run, an ad-hoc script and
// a mis-started worker must not be able to post to a public channel. NODE_ENV is not a usable signal here
// (ad-hoc runs leave it unset), so the gate reads one explicit opt-in, NOTIFY_LIVE=1, and anything else,
// including an unset variable, is a refusal.

export const LIVE_SEND_ENV = "NOTIFY_LIVE";

/** The value that turns sending on: exactly "1". */
export const LIVE_SEND_VALUE = "1";

/** Why a sender stopped when the gate was not opened, worded for the log line. */
export const GATE_OFF_REASON = `${LIVE_SEND_ENV} is not "${LIVE_SEND_VALUE}"`;

/** Whether this process may send. Read on every call: a test may open the gate for one sender only. */
export function liveSendAllowed(): boolean {
  return process.env[LIVE_SEND_ENV] === LIVE_SEND_VALUE;
}

/** What a sender tells its caller when nothing was sent. */
export interface SuppressedResult {
  ok: true;
  suppressed: true;
  reason: string;
}

/**
 * The answer of a refused send: nothing leaves the process, one line on stderr names the channel and the
 * reason, and the caller sees the ordinary success shape with the suppression marked. A business flow that
 * only checks `ok` therefore keeps running, and the record it writes says what happened.
 */
export function suppressed(channel: string, reason: string): SuppressedResult {
  console.error(`[notify] ${channel} suppressed: ${reason}`);
  return { ok: true, suppressed: true, reason };
}
