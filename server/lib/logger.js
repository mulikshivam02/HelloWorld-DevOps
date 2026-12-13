// Structured JSON logs (pino) on stdout, collected by Promtail/Loki in the cluster.
// Every line written while handling a request carries its reqId.
// LOG_LEVEL: trace | debug | info (default) | warn | error | fatal | silent.
const pino = require("pino")
const { getRequestId } = require("./requestContext")

const logger = pino({
  level: process.env.LOG_LEVEL || "info",
  base: { service: "monolith" },
  mixin() {
    const reqId = getRequestId()
    return reqId ? { reqId } : {}
  },
  // Defence in depth: never write credentials, even if an object containing them is logged.
  redact: {
    paths: [
      "password",
      "*.password",
      "token",
      "*.token",
      "otp",
      "*.otp",
      "req.headers.authorization",
      "req.headers.cookie",
    ],
    censor: "[redacted]",
  },
})

module.exports = logger
