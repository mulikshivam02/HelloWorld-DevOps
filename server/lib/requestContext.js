// Per-request context (the request id) that follows the request through async code:
// log lines and published events pick it up without passing it around.
const { AsyncLocalStorage } = require("async_hooks")
const { randomUUID } = require("crypto")

const storage = new AsyncLocalStorage()

// Accept a caller's x-request-id only if it is a short, plain token.
const VALID_ID = /^[A-Za-z0-9._:-]{1,128}$/

// Express middleware: reuse or create the request id, echo it in the response, and run
// the rest of the request inside its context.
function requestId(req, res, next) {
  const incoming = req.get("x-request-id")
  req.id = incoming && VALID_ID.test(incoming) ? incoming : randomUUID()
  res.setHeader("x-request-id", req.id)
  storage.run({ requestId: req.id }, next)
}

const getRequestId = () => storage.getStore()?.requestId ?? null

module.exports = { requestId, getRequestId }
