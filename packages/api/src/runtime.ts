import { AsyncLocalStorage } from "node:async_hooks";
const storage = new AsyncLocalStorage<{ environment: Cloudflare.Env; provider?: typeof fetch }>();
export function withEnvironment<T>(environment: Cloudflare.Env, action: () => T, provider?: typeof fetch): T {
 return storage.run({ environment, provider }, action);
}
export const providerFetch: typeof fetch = (...args) => (storage.getStore()?.provider ?? globalThis.fetch)(...args);
export const env = new Proxy({} as Cloudflare.Env, {
 get(_target, property) {
  const environment = storage.getStore();
  if (!environment) throw new Error("Request environment is unavailable");
  return Reflect.get(environment.environment, property);
 },
});
