export default [
  {
    files: ["lib/operations/*.mjs", "scripts/operations/*.mjs"],
    languageOptions: { ecmaVersion: "latest", sourceType: "module" },
    rules: {
      "no-unreachable": "error",
      "no-constant-condition": ["error", { checkLoops: false }],
      "no-dupe-args": "error",
      "no-dupe-keys": "error",
      "no-duplicate-case": "error",
      "valid-typeof": "error",
      "constructor-super": "error",
      "no-unsafe-finally": "error",
    },
  },
];
