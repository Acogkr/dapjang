import { FREE_DAILY } from "@reply/shared/domain";

// One atomic UPDATE reserves a slot. Only one AI request per account can run.
export const RESERVE_SQL = `UPDATE accounts SET
  active_job = ?1, active_since = ?2,
  active_source = CASE WHEN day_key <> ?3 OR free_used < ${FREE_DAILY} THEN 'free' WHEN temporary_credits > 0 THEN 'temporary' ELSE 'paid' END,
  temporary_credits = temporary_credits - CASE WHEN day_key = ?3 AND free_used >= ${FREE_DAILY} AND temporary_credits > 0 THEN 1 ELSE 0 END,
  credits = credits - CASE WHEN day_key = ?3 AND free_used >= ${FREE_DAILY} AND temporary_credits = 0 THEN 1 ELSE 0 END,
  free_used = CASE WHEN day_key <> ?3 THEN 1 WHEN free_used < ${FREE_DAILY} THEN free_used + 1 ELSE free_used END,
  day_key = ?3
  WHERE user_id = ?4 AND active_job IS NULL
    AND (day_key <> ?3 OR free_used < ${FREE_DAILY} OR temporary_credits > 0 OR credits > 0)
  RETURNING active_source`;

export const REFUND_SQL = `UPDATE accounts SET
  free_used = MAX(0, free_used - CASE WHEN active_source = 'free' THEN 1 ELSE 0 END),
  credits = credits + CASE WHEN active_source = 'paid' THEN 1 ELSE 0 END,
  temporary_credits = temporary_credits + CASE WHEN active_source = 'temporary' THEN 1 ELSE 0 END,
  active_job = NULL, active_source = NULL, active_since = NULL
  WHERE user_id = ?1 AND active_job = ?2`;

export const RELEASE_SQL = `UPDATE accounts SET active_job = NULL, active_source = NULL, active_since = NULL
  WHERE user_id = ?1 AND active_job = ?2`;
