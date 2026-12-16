import { startCompanion } from "../../lib/operations/companion.mjs";
await startCompanion({ tenant: process.argv[2] });
