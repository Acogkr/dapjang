import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { clientBootstrapRecovery } from '../apps/web/lib/client-bootstrap.ts';

function browser() {
  const listeners: ((event: unknown) => void)[] = [];
  const timers: (() => void)[] = [];
  const storage = new Map<string, string>();
  const state = { reloads: 0, dataset: {} as Record<string, string>, storageAvailable: true };
  const context = {
    window: { addEventListener: (_: string, listener: (event: unknown) => void) => listeners.push(listener) },
    document: { documentElement: { dataset: state.dataset } },
    location: { href: 'https://app.example/', origin: 'https://app.example', reload: () => state.reloads++ },
    sessionStorage: {
      getItem: (key: string) => { if (!state.storageAvailable) throw Error('blocked'); return storage.get(key) ?? null; },
      setItem: (key: string, value: string) => storage.set(key, value),
    },
    setTimeout: (callback: () => void) => timers.push(callback), URL,
  };
  const load = () => { listeners.length = 0; runInNewContext(clientBootstrapRecovery, context); };
  load();
  return {
    state, load,
    fail: (src = '/_next/static/chunks/app.js') => listeners.forEach(listener => listener({ target: { tagName: 'SCRIPT', src } })),
    flush: () => { while (timers.length) timers.shift()!(); },
  };
}

test('initial chunk failures recover once, without a reload loop across page loads', () => {
  const page = browser();
  page.fail(); page.fail(); page.flush();
  assert.equal(page.state.reloads, 1);
  page.load(); page.fail(); page.flush();
  assert.equal(page.state.reloads, 1);
});

test('never reloads interactive pages or failures unrelated to app chunks', () => {
  const page = browser();
  page.fail('https://another.example/_next/static/app.js');
  page.fail('/favicon.svg'); page.flush();
  assert.equal(page.state.reloads, 0);
  page.fail(); page.state.dataset.appReady = 'true'; page.flush();
  assert.equal(page.state.reloads, 0);
  page.fail(); page.flush();
  assert.equal(page.state.reloads, 0);
});

test('does not risk a reload loop when session storage is unavailable', () => {
  const page = browser(); page.state.storageAvailable = false;
  page.fail(); page.flush();
  assert.equal(page.state.reloads, 0);
});
