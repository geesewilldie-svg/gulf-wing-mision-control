import { Operations } from "@/lib/operations/store.mjs";
// The CLI worker and authenticated Next routes share the same local database and policy engine.
export function withOperations<T>(fn: (store: Operations) => T): T {
  const store = new Operations();
  try {
    return fn(store);
  } finally {
    store.close();
  }
}
