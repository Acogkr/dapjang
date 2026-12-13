import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfileSync } from '@reply/shared/profile-sync';
import { nextReset } from '@reply/shared/domain';

type Snapshot = { user: string | null; usage: { freeRemaining: number; resetsAt: string } | null };
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
function fixture() {
  const window = new EventTarget(), document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  let busy = false, time = Date.parse('2026-12-01T14:59:59.000Z'), calls = 0;
  const pending: { resolve: (value: Snapshot) => void; reject: (error: Error) => void }[] = [];
  const applied: Snapshot[] = [], errors: unknown[] = [];
  const timers = new Map<ReturnType<typeof setTimeout>, { callback: () => void; at: number }>();
  let timerId = 0;
  const sync = createProfileSync({
    window, document, isBusy: () => busy, now: () => time,
    load: () => { calls++; return new Promise<Snapshot>((resolve, reject) => pending.push({ resolve, reject })); },
    apply: value => applied.push(value), onError: error => errors.push(error),
    setTimer: (callback, delay) => { const id = ++timerId as unknown as ReturnType<typeof setTimeout>; timers.set(id, { callback, at: time + delay }); return id; },
    clearTimer: id => { timers.delete(id); },
  });
  const snapshot = (freeRemaining = 0, user: string | null = 'alice'): Snapshot => ({ user, usage: user ? { freeRemaining, resetsAt: nextReset(time) } : null });
  return {
    sync, window, document, pending, applied, errors, timers, snapshot,
    calls: () => calls, busy: (value: boolean) => { busy = value; },
    async answer(value = snapshot()) { await flush(); assert.ok(pending.length); pending.shift()!.resolve(value); await flush(); },
    async advance(to: number) { time = to; for (const [id, timer] of timers) if (timer.at <= time) { timers.delete(id); timer.callback(); } await flush(); },
  };
}

test('returning to a visible tab coalesces focus, visibility and online into one current account read', async t => {
  const h = fixture(); t.after(h.sync.dispose);
  await h.answer();
  h.document.visibilityState = 'hidden';
  h.window.dispatchEvent(new Event('focus')); h.window.dispatchEvent(new Event('online')); h.document.dispatchEvent(new Event('visibilitychange'));
  await flush(); assert.equal(h.calls(), 1);
  h.document.visibilityState = 'visible';
  h.document.dispatchEvent(new Event('visibilitychange')); h.window.dispatchEvent(new Event('focus')); h.window.dispatchEvent(new Event('online'));
  await flush(); assert.equal(h.calls(), 2);
  await h.answer(h.snapshot(3));
  assert.equal(h.applied.at(-1)!.usage!.freeRemaining, 3);
});

test('an already-open screen refreshes its exhausted allowance at Korea midnight', async t => {
  const h = fixture(); t.after(h.sync.dispose);
  await h.answer();
  assert.equal(h.timers.size, 1);
  await h.advance(Date.parse('2026-12-01T15:00:00.100Z'));
  assert.equal(h.calls(), 2);
  await h.answer(h.snapshot(5));
  assert.equal(h.applied.at(-1)!.usage!.freeRemaining, 5);
  assert.equal([...h.timers.values()][0].at, Date.parse('2026-12-02T15:00:00.100Z'));
});

test('tab returns during a mutation wait until idle and refresh only once', async t => {
  const h = fixture(); t.after(h.sync.dispose);
  await h.answer(); h.busy(true); h.sync.invalidate();
  h.window.dispatchEvent(new Event('focus')); h.window.dispatchEvent(new Event('online')); await h.sync.refresh();
  assert.equal(h.calls(), 1);
  h.busy(false); h.sync.idle(); h.sync.idle(); await flush();
  assert.equal(h.calls(), 2);
  await h.answer(h.snapshot(2)); assert.equal(h.applied.at(-1)!.usage!.freeRemaining, 2);
});

test('an old profile response cannot replace post-mutation usage or a newer account', async t => {
  const h = fixture(); t.after(h.sync.dispose);
  await h.answer();
  void h.sync.refresh(); await flush(); const old = h.pending.shift()!;
  h.busy(true); h.sync.invalidate(); h.busy(false); h.sync.idle(); await flush();
  await h.answer(h.snapshot(5, 'bob'));
  old.resolve(h.snapshot(0, 'alice')); await flush();
  assert.deepEqual(h.applied.map(value => value.user), ['alice', 'bob']);
  assert.equal(h.applied.at(-1)!.usage!.freeRemaining, 5);
});

test('expired sign-in is delivered as guest state instead of retaining signed-in account data', async t => {
  const h = fixture(); t.after(h.sync.dispose);
  await h.answer(); h.window.dispatchEvent(new Event('focus'));
  await h.answer(h.snapshot(0, null));
  assert.deepEqual(h.applied.at(-1), { user: null, usage: null });
  assert.equal(h.timers.size, 0);
});

test('a failed refresh preserves the last state and an online event can recover', async t => {
  const h = fixture(); t.after(h.sync.dispose);
  await h.answer(); void h.sync.refresh(); await flush();
  const failure = new Error('offline'); h.pending.shift()!.reject(failure); await flush();
  assert.deepEqual(h.errors, [failure]); assert.equal(h.applied.length, 1);
  h.window.dispatchEvent(new Event('online')); await h.answer(h.snapshot(4));
  assert.equal(h.applied.at(-1)!.usage!.freeRemaining, 4);
});

test('unmount removes timers and listeners and ignores a late account response', async () => {
  const h = fixture(); await h.answer(); void h.sync.refresh(); await flush();
  h.sync.dispose(); h.pending.shift()!.resolve(h.snapshot(5, 'bob'));
  h.window.dispatchEvent(new Event('focus')); h.window.dispatchEvent(new Event('online')); h.document.dispatchEvent(new Event('visibilitychange')); await flush();
  assert.equal(h.calls(), 2); assert.equal(h.applied.length, 1); assert.equal(h.timers.size, 0);
});

test('an incorrect client clock does not create a zero-delay refresh loop', async t => {
  const h = fixture(); t.after(h.sync.dispose);
  await h.answer({ user: 'alice', usage: { freeRemaining: 0, resetsAt: '2026-12-01T14:00:00Z' } });
  assert.equal([...h.timers.values()][0].at, Date.parse('2026-12-01T15:00:59Z'));
  assert.equal(h.calls(), 1);
});
