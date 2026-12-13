import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { koreaDay, nextReset, usageView, verifyPayment } from "@reply/shared/domain";
import { RESERVE_SQL, REFUND_SQL, RELEASE_SQL } from "@reply/api/quota-sql";

function db() {
  const database = new DatabaseSync(":memory:");
  database.exec(`CREATE TABLE accounts(user_id TEXT PRIMARY KEY,day_key TEXT NOT NULL DEFAULT '',free_used INTEGER NOT NULL DEFAULT 0,credits INTEGER NOT NULL DEFAULT 0,temporary_credits INTEGER NOT NULL DEFAULT 0,active_job TEXT,active_source TEXT,active_since INTEGER); INSERT INTO accounts(user_id) VALUES('alice'),('bob');`);
  return database;
}
test("Korea midnight resets daily allowance", () => {
  const before = Date.parse("2026-11-29T14:59:59Z"), after = before + 1000;
  assert.equal(koreaDay(before), "2026-11-29"); assert.equal(koreaDay(after), "2026-11-30");
  assert.equal(nextReset(before), "2026-11-29T15:00:00.000Z");
  assert.equal(usageView({ day_key: "2026-11-29", free_used: 5, credits: 99 }, after).freeRemaining, 5);
});
test("five free successes, sixth denied, another user unaffected", () => {
  const d = db();
  for (let i = 0; i < 5; i++) {
    assert.ok(d.prepare(RESERVE_SQL).get(`job${i}`, i, "2026-11-29", "alice"));
    d.prepare(RELEASE_SQL).run("alice", `job${i}`);
  }
  assert.equal(d.prepare(RESERVE_SQL).get("job6", 6, "2026-11-29", "alice"), undefined);
  assert.ok(d.prepare(RESERVE_SQL).get("bob1", 4, "2026-11-29", "bob"));
  d.close();
});
test("active requests block concurrent reservations and failure refunds exactly once", () => {
  const d = db();
  assert.ok(d.prepare(RESERVE_SQL).get("job1", 1, "2026-11-29", "alice"));
  assert.equal(d.prepare(RESERVE_SQL).get("job2", 2, "2026-11-29", "alice"), undefined);
  d.prepare(REFUND_SQL).run("alice", "job1"); d.prepare(REFUND_SQL).run("alice", "job1");
  assert.equal(d.prepare("SELECT free_used FROM accounts WHERE user_id='alice'").get()!.free_used, 0);
  d.close();
});
test("existing users with three uses get two more free uses before paid credits", () => {
  const d = db();
  d.prepare("UPDATE accounts SET day_key='2026-11-30',free_used=3,credits=100 WHERE user_id='alice'").run();
  assert.equal(usageView({ day_key: "2026-11-30", free_used: 3, credits: 100 }, Date.parse("2026-11-30T03:00:00Z")).freeRemaining, 2);
  for (let i = 4; i <= 5; i++) {
    const reservation = d.prepare(RESERVE_SQL).get(`job${i}`, i, "2026-11-30", "alice");
    assert.equal(reservation!.active_source, "free");
    d.prepare(RELEASE_SQL).run("alice", `job${i}`);
  }
  assert.equal(d.prepare("SELECT credits FROM accounts WHERE user_id='alice'").get()!.credits, 100);
  assert.equal(d.prepare(RESERVE_SQL).get("job6", 6, "2026-11-30", "alice")!.active_source, "paid");
  assert.equal(d.prepare("SELECT credits FROM accounts WHERE user_id='alice'").get()!.credits, 99);
  d.close();
});
test("paid credits used after free quota; refund and next day preserve balance", () => {
  const d = db();
  d.prepare("UPDATE accounts SET day_key='2026-11-29',free_used=5,credits=100 WHERE user_id='alice'").run();
  d.prepare(RESERVE_SQL).get("paid1", 1, "2026-11-29", "alice");
  assert.equal(d.prepare("SELECT credits FROM accounts WHERE user_id='alice'").get()!.credits, 99);
  d.prepare(REFUND_SQL).run("alice", "paid1");
  assert.equal(d.prepare("SELECT credits FROM accounts WHERE user_id='alice'").get()!.credits, 100);
  d.prepare(RESERVE_SQL).get("newday", 2, "2026-11-30", "alice");
  const row = d.prepare("SELECT credits,free_used FROM accounts WHERE user_id='alice'").get()!;
  assert.equal(row.credits, 100); assert.equal(row.free_used, 1);
  d.close();
});
test("payment approval rejects forged amount, currency, status, owner order or key", () => {
  const payment = { status: "DONE", orderId: "order1", totalAmount: 3000, paymentKey: "key1", currency: "KRW" };
  const order = { id: "order1", amount: 3000 };
  assert.equal(verifyPayment(payment, order, "key1"), true);
  for (const bad of [{totalAmount:1},{currency:"USD"},{status:"WAITING_FOR_DEPOSIT"},{orderId:"other"},{paymentKey:"other"}]) assert.equal(verifyPayment({...payment,...bad},order,"key1"),false);
});
test("repeated confirmed payment credits only once using atomic batch conditions", () => {
  const d = db();
  d.exec("CREATE TABLE orders(id TEXT PRIMARY KEY,user_id TEXT,status TEXT); INSERT INTO orders VALUES('order1','alice','pending')");
  for (let i=0; i<2; i++) {
    d.exec("BEGIN");
    d.prepare("UPDATE accounts SET credits=credits+? WHERE user_id=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND user_id=? AND status='pending')").run(100,"alice","order1","alice");
    d.prepare("UPDATE orders SET status='paid' WHERE id=? AND user_id=? AND status='pending'").run("order1","alice");
    d.exec("COMMIT");
  }
  assert.equal(d.prepare("SELECT credits FROM accounts WHERE user_id='alice'").get()!.credits, 100);
  assert.equal(d.prepare("SELECT credits FROM accounts WHERE user_id='bob'").get()!.credits, 0);
  d.close();
});
