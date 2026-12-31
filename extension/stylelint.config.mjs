export default {
  extends: ["stylelint-config-standard"],
  reportInvalidScopeDisables: true,
  reportNeedlessDisables: true,
  rules: {
    // Tailwind directives.
    "at-rule-no-unknown": [
      true,
      { ignoreAtRules: ["apply", "custom-variant", "source", "theme"] },
    ],
    // Does not understand utility lists after @apply.
    "at-rule-prelude-no-invalid": [true, { ignoreAtRules: ["apply"] }],
    "import-notation": "string",
  },
};
