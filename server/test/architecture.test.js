// The module-boundary lint rules (eslint.config.js) must actually fire. ESLint runs in a
// child process because it loads its config with a dynamic import().
const path = require("path")
const { spawnSync } = require("child_process")

const LINT_SCRIPT = `
const { ESLint } = require("eslint")
let input = ""
process.stdin.on("data", (chunk) => (input += chunk))
process.stdin.on("end", async () => {
  const eslint = new ESLint({ cwd: process.cwd() })
  const out = []
  for (const { filePath, code } of JSON.parse(input)) {
    const [result] = await eslint.lintText(code, { filePath })
    out.push(result.messages.filter((m) => m.ruleId === "no-restricted-syntax").length)
  }
  process.stdout.write(JSON.stringify(out))
})
`

function boundaryViolations(cases) {
  const result = spawnSync(process.execPath, ["-e", LINT_SCRIPT], {
    cwd: path.join(__dirname, ".."),
    input: JSON.stringify(cases),
    encoding: "utf8",
  })
  if (result.status !== 0) throw new Error(result.stderr)
  return JSON.parse(result.stdout)
}

const req = (spec) => `const x = require(${JSON.stringify(spec)})\nmodule.exports = x\n`

describe("module boundaries (ESLint)", () => {
  const cases = [
    // [file, required path, violation expected]
    ["modules/review/controllers/x.js", "../../course/models/Course", true],
    ["modules/ai/controllers/x.js", "../../course/ownership", true],
    ["modules/payment/x.js", "../enrollment/models/Enrollment", true],
    ["modules/identity/controllers/x.js", "../../notification/mail/mailSender", true],
    ["modules/payment/controllers/x.js", "nodemailer", true],
    ["lib/x.js", "../modules/course/service", true],
    ["app.js", "nodemailer", true],
    ["modules/review/controllers/x.js", "../../course/service", false],
    ["modules/course/controllers/x.js", "../ownership", false],
    ["modules/course/controllers/x.js", "../models/Course", false],
    ["modules/notification/service.js", "nodemailer", false],
    ["modules/ai/controllers/x.js", "../../../lib/events", false],
  ]

  it("flags cross-module internals, email outside notification and lib -> modules", () => {
    const counts = boundaryViolations(
      cases.map(([filePath, spec]) => ({ filePath: path.join(__dirname, "..", filePath), code: req(spec) }))
    )
    const outcome = cases.map(([file, spec], i) => [file, spec, counts[i] > 0])
    expect(outcome).toEqual(cases)
  }, 60000)
})
