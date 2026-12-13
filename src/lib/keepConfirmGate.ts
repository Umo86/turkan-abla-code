/**
 * "Is this you?" gate for everything that acts on a customer's stored details
 * WITHOUT her being there: marketing and re-engagement email, SMS (marketing
 * and reminders), list syncs, campaign audiences.
 *
 * Why: when the inbox is proved in the browser that started the account
 * (verify later, "keep"), finishVerification marks the profile verified at
 * once, but the details in it - name, date of birth, phone, marketing consent
 * - may have been typed by someone else who pre-registered her address. They
 * are hers only once she answers "Yes, keep them" (confirmKeptData); until
 * then account_verification.keep_confirm_pending is true. Nothing that runs
 * on its own may use those details meanwhile: a consent she never gave is no
 * consent, and a planted phone number would receive her messages.
 *
 * This is the ONE place the rule lives. tests/keep-confirm-gate.test.mjs
 * walks the senders and fails if one reads consent or a stored phone without
 * going through here. Her own interactive actions are not gated here.
 *
 * Dependency-free on purpose (node --test type-strips it).
 */

export interface SqlRunner {
  sql(query: string, params: unknown[]): Promise<Record<string, unknown>[]>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const KEEP_CONFIRM_PENDING_SQL = `select v.user_id::text as id
   from public.account_verification v
  where v.keep_confirm_pending and v.user_id = any($1::uuid[])`;

/**
 * The ids (of those given) whose "Is this you?" is still unanswered.
 * Before migration 0043/0044 the table or column does not exist: nothing can
 * be pending then. Any other error is thrown, so a sender fails closed.
 */
export async function keepConfirmPendingIds(admin: SqlRunner, ids: Iterable<string>): Promise<Set<string>> {
  const list = [...new Set([...ids].map(String).filter((id) => UUID.test(id)))];
  if (list.length === 0) return new Set();
  let rows: Record<string, unknown>[];
  try {
    rows = await admin.sql(KEEP_CONFIRM_PENDING_SQL, [list]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/(keep_confirm_pending|account_verification).*does not exist|does not exist.*(keep_confirm_pending|account_verification)/i.test(message)) return new Set();
    throw error;
  }
  return new Set(rows.map((row) => String(row.id)));
}

/** The rows whose customer has no unanswered "Is this you?". Order kept. */
export async function withoutKeepConfirmPending<T>(admin: SqlRunner, rows: readonly T[], idOf: (row: T) => unknown): Promise<T[]> {
  const pending = await keepConfirmPendingIds(admin, rows.map((row) => String(idOf(row) ?? "")));
  if (pending.size === 0) return [...rows];
  return rows.filter((row) => !pending.has(String(idOf(row) ?? "")));
}

/** One customer: true while her "Is this you?" is unanswered. */
export async function isKeepConfirmPending(admin: SqlRunner, uid: unknown): Promise<boolean> {
  const id = String(uid ?? "");
  return (await keepConfirmPendingIds(admin, [id])).has(id);
}
