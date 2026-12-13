import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { TEMPORARY_CREDIT_PACKS, usageView } from "@reply/shared/domain";
import { GRANT_TEMPORARY_CREDITS_SQL, RECORD_TEMPORARY_TICKET_SQL } from "@reply/api/ticket-sql";
import { RESERVE_SQL, REFUND_SQL, RELEASE_SQL } from "@reply/api/quota-sql";

function database() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../packages/database/migrations/0000_sleepy_the_professor.sql", import.meta.url), "utf8"));
  db.exec("INSERT INTO accounts(user_id,credits) VALUES('alice',17),('bob',0)");
  db.exec(readFileSync(new URL("../packages/database/migrations/0001_slimy_blue_shield.sql", import.meta.url), "utf8"));
  return db;
}
function grant(db: DatabaseSync, id: string, packIndex = 0, user = "alice") {
  const pack = TEMPORARY_CREDIT_PACKS[packIndex];
  db.exec("BEGIN");
  try {
    db.prepare(GRANT_TEMPORARY_CREDITS_SQL).run(pack.credits, user, id);
    db.prepare(RECORD_TEMPORARY_TICKET_SQL).run(id, user, pack.id, pack.credits, pack.amount, 1);
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
}
test("migration preserves paid balances and starts temporary credits at zero", () => {
  const db = database();
  assert.deepEqual({ ...db.prepare("SELECT credits,temporary_credits FROM accounts WHERE user_id='alice'").get() }, { credits: 17, temporary_credits: 0 });
  db.close();
});
test("each selected amount issues the matching count without creating paid orders", () => {
  const db = database();
  TEMPORARY_CREDIT_PACKS.forEach((pack, i) => {
    grant(db, `request${i}`, i);
    const ticket = db.prepare("SELECT credits,preview_amount FROM temporary_tickets WHERE id=?").get(`request${i}`)!;
    assert.equal(ticket.credits, pack.credits);
    assert.equal(ticket.preview_amount, pack.amount);
  });
  assert.equal(db.prepare("SELECT temporary_credits FROM accounts WHERE user_id='alice'").get()!.temporary_credits, 600);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM orders").get()!.n, 0);
  db.close();
});
test("retries, conflicting packs and another account cannot reuse a grant ID", () => {
  const db = database();
  grant(db, "same"); grant(db, "same"); grant(db, "same", 2); grant(db, "same", 0, "bob");
  assert.equal(db.prepare("SELECT temporary_credits FROM accounts WHERE user_id='alice'").get()!.temporary_credits, 100);
  assert.equal(db.prepare("SELECT temporary_credits FROM accounts WHERE user_id='bob'").get()!.temporary_credits, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM temporary_tickets").get()!.n, 1);
  db.close();
});
test("free allowance precedes temporary tickets, which precede paid credits", () => {
  const db = database(); grant(db, "grant");
  for (let i = 0; i < 5; i++) {
    assert.equal(db.prepare(RESERVE_SQL).get(`free${i}`, i, "2026-12-01", "alice")!.active_source, "free");
    db.prepare(RELEASE_SQL).run("alice", `free${i}`);
  }
  assert.equal(db.prepare(RESERVE_SQL).get("temporary", 6, "2026-12-01", "alice")!.active_source, "temporary");
  const row = db.prepare("SELECT credits,temporary_credits FROM accounts WHERE user_id='alice'").get()!;
  assert.equal(row.temporary_credits, 99); assert.equal(row.credits, 17);
  db.close();
});
test("failed requests restore the same temporary balance exactly once; midnight preserves it", () => {
  const db = database(); grant(db, "grant");
  db.exec("UPDATE accounts SET day_key='2026-12-01',free_used=5 WHERE user_id='alice'");
  db.prepare(RESERVE_SQL).get("failed", 6, "2026-12-01", "alice");
  db.prepare(REFUND_SQL).run("alice", "failed"); db.prepare(REFUND_SQL).run("alice", "failed");
  const row = db.prepare("SELECT * FROM accounts WHERE user_id='alice'").get()!;
  assert.equal(row.temporary_credits, 100); assert.equal(row.credits, 17);
  assert.equal(usageView({ day_key: String(row.day_key), free_used: Number(row.free_used), credits: Number(row.credits), temporary_credits: Number(row.temporary_credits) }, Date.parse("2026-12-01T15:00:00Z")).temporaryCredits, 100);
  assert.equal(db.prepare(RESERVE_SQL).get("new-day", 7, "2026-12-02", "alice")!.active_source, "free");
  db.close();
});

test("the last temporary ticket leaves paid credits intact, then paid credits take over", () => {
  const db = database();
  db.exec("UPDATE accounts SET day_key='2026-12-01',free_used=5,temporary_credits=1 WHERE user_id='alice'");
  assert.equal(db.prepare(RESERVE_SQL).get("last-temporary", 6, "2026-12-01", "alice")!.active_source, "temporary");
  assert.deepEqual({ ...db.prepare("SELECT credits,temporary_credits FROM accounts WHERE user_id='alice'").get() }, { credits: 17, temporary_credits: 0 });
  db.prepare(RELEASE_SQL).run("alice", "last-temporary");
  assert.equal(db.prepare(RESERVE_SQL).get("first-paid", 7, "2026-12-01", "alice")!.active_source, "paid");
  assert.deepEqual({ ...db.prepare("SELECT credits,temporary_credits FROM accounts WHERE user_id='alice'").get() }, { credits: 16, temporary_credits: 0 });
  db.close();
});
