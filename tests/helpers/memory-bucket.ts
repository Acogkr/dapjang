// R2 substitute for isolated route tests, never used by the application bundle.
export function memoryBucket() {
  type Stored = { bytes: Uint8Array; uploaded: Date };
  const objects = new Map<string, Stored>();
  let failure: "put" | "get" | "head" | "delete" | null = null;
  const meta = (key: string, object: Stored) => ({ key, uploaded: object.uploaded, size: object.bytes.byteLength });
  const binding = {
    async put(key: string, value: Uint8Array) {
      if (failure === "put") throw new Error("isolated R2 write failure");
      const object = { bytes: Uint8Array.from(value), uploaded: new Date() }; objects.set(key, object);
      return meta(key, object);
    },
    async head(key: string) {
      if (failure === "head") throw new Error("isolated R2 head failure");
      const object = objects.get(key); return object ? meta(key, object) : null;
    },
    async get(key: string) {
      if (failure === "get") throw new Error("isolated R2 read failure");
      const object = objects.get(key);
      return object ? { ...meta(key, object), body: new Response(Uint8Array.from(object.bytes).buffer).body } : null;
    },
    async delete(key: string) {
      if (failure === "delete") throw new Error("isolated R2 delete failure");
      objects.delete(key);
    },
  };
  return { binding, objects, fail: (next: typeof failure) => { failure = next; } };
}
