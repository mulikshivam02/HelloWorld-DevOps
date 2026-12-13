// ESLint flat config for the backend.
//
// Module boundaries (plan Phase 0): code in server/modules/<name> may use another
// module only through that module's service.js. Email may only be sent from the
// notification module, and lib/ (shared infrastructure) must not depend on modules/.
// The server is CommonJS, and core `no-restricted-imports` only sees `import`
// declarations, so these rules match require() calls with `no-restricted-syntax`.
const js = require("@eslint/js")
const globals = require("globals")

const MODULES = [
  "identity",
  "course",
  "enrollment",
  "payment",
  "review",
  "certificate",
  "ai",
  "notification",
]

// esquery regexes cannot contain "/", so path separators are written as \x2F.
const SEP = "\\x2F"
const requireMatching = (pattern) =>
  `CallExpression[callee.name='require'][arguments.0.value=/${pattern}/]`

const nodemailerRule = {
  selector: "CallExpression[callee.name='require'][arguments.0.value='nodemailer']",
  message: "Only the notification module sends email. Publish an event instead (lib/events).",
}

function boundaryRules(moduleName) {
  const others = MODULES.filter((name) => name !== moduleName).join("|")
  const rules = [
    {
      // ../../<other>/anything-but-service
      selector: requireMatching(`(^|${SEP})(${others})${SEP}(?!service$)`),
      message:
        "Use the other module's service.js (or its events) instead of its models, controllers, routes or internals.",
    },
  ]
  if (moduleName !== "notification") rules.push(nodemailerRule)
  return rules
}

module.exports = [
  { ignores: ["node_modules/**", "coverage/**"] },
  js.configs.recommended,
  {
    files: ["**/*.js"],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "commonjs",
      globals: { ...globals.node },
    },
    rules: {
      "no-unused-vars": ["error", { args: "none", caughtErrors: "none" }],
    },
  },
  {
    files: ["test/**/*.js", "__mocks__/**/*.js", "jest.config.js"],
    languageOptions: { globals: { ...globals.jest } },
  },

  // Module boundaries
  ...MODULES.map((name) => ({
    files: [`modules/${name}/**/*.js`],
    rules: { "no-restricted-syntax": ["error", ...boundaryRules(name)] },
  })),
  {
    files: ["lib/**/*.js"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: requireMatching(`(^|${SEP})modules${SEP}`),
          message: "lib/ is shared infrastructure; it must not depend on modules/.",
        },
        nodemailerRule,
      ],
    },
  },
  {
    files: ["app.js", "index.js"],
    rules: { "no-restricted-syntax": ["error", nodemailerRule] },
  },
]
