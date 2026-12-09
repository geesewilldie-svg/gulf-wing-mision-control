# JARVIS M1 Windows repair plan

Based on actual Windows Node 26.12.1 test run: 68/72 pass.

## Confirmed portability mismatches
- `tests/core.test.ts` uses `sleep`, `env`, and `false` executables; these are Unix tools and cannot be assumed present on Windows.
- `app/tools/builtin.ts` uses `spawn(argv[0], ..., shell:false)`, so missing executables produce uncertain execution rather than expected success; replace tests with cross-platform Node-based fixtures, not shell:true.
- `app/coordinator/boss.ts` parses `write <path>: <text>`; Windows drive-letter colons make this ambiguous. Change parser to recognize a separator colon followed by whitespace, or adopt a structured tool schema; add tests for drive-letter paths and paths containing colons.
- `app/tools/builtin.ts` already has Windows `taskkill /PID /T /F` handling. Its cancellation and emergency-stop paths require independent Windows process-tree tests using a Node child fixture, rather than Unix `sleep`.

## Work order
1. Preserve original JARVIS zip and keep experiments in isolated worktree.
2. Replace Unix-only test fixture commands with `process.execPath` plus small Node fixture scripts.
3. Repair Windows drive-path parsing and verify independent readback.
4. Confirm process registration, cancellation, timeout and emergency stop against a real Windows child process.
5. Run all 72 tests; only then create NEXUS integration adapters behind feature flags.
6. Map JARVIS memory, broker, model adapters, browser and policy to NEXUS existing modules; preserve NEXUS as source of truth.

No tests are claimed fixed by this document. No deployment authorized.
