// Run together in one D1 batch. A repeated request ID cannot add credits twice.
export const GRANT_TEMPORARY_CREDITS_SQL = `UPDATE accounts SET temporary_credits = temporary_credits + ?1
  WHERE user_id = ?2 AND NOT EXISTS(SELECT 1 FROM temporary_tickets WHERE id = ?3)`;

export const RECORD_TEMPORARY_TICKET_SQL = `INSERT INTO temporary_tickets
  (id, user_id, pack_id, credits, preview_amount, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
  ON CONFLICT(id) DO NOTHING`;
