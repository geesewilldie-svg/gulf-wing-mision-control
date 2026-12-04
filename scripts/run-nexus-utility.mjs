// One numeric utility call inside a bounded, source-only WebAssembly guest.
import { parentPort, workerData } from "node:worker_threads";
import usd from "../lib/foundation/usd-contract.json" with { type: "json" };
import duration from "../lib/foundation/task-duration-contract.json" with { type: "json" };
import { createGuest } from "./nexus-wasm-runtime.mjs";
const { value, profileId } = workerData;
let contract, expected;
if (
  profileId === usd.id &&
  typeof value === "number" &&
  Number.isFinite(value)
) {
  contract = usd;
  expected = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
} else if (
  profileId === duration.id &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= 10080
) {
  contract = duration;
  expected =
    Math.floor(value / 60) + "h " + String(value % 60).padStart(2, "0") + "m";
} else {
  throw Error("Invalid utility profile or input");
}
const guest = await createGuest(workerData.candidate, { sourceOnly: true });
const { files, vm, evaluate, namespace } = guest;
let module, fn, amount, result, text;
try {
  const file = "/candidate/" + contract.sourcePath.replace(/\.ts$/, ".js");
  if (!files.has(file)) throw Error("Utility module is missing");
  module = namespace(evaluate(files.get(file), file, { type: "module" }));
  fn = vm.getProp(module, contract.exportName);
  if (vm.typeof(fn) !== "function")
    throw Error("Utility export is unavailable");
  amount = vm.newNumber(value);
  result = vm.callFunction(fn, vm.undefined, [amount]);
  if (result.error || vm.typeof(result.value) !== "string")
    throw Error("Isolated utility failed to return a string");
  text = vm.getString(result.value);
  if (text.length > 512) throw Error("Utility output exceeds its budget");
  if (text !== expected)
    throw Error("Utility result failed its per-input contract check");
} finally {
  if (result?.error?.alive) result.error.dispose();
  if (result?.value?.alive) result.value.dispose();
  if (amount?.alive) amount.dispose();
  if (fn?.alive) fn.dispose();
  if (module?.alive) module.dispose();
  guest.dispose();
}
parentPort.postMessage({ text, engine: "quickjs-wasm-0.32.0", checked: true });
