// One access-log line per request (method, url, status, duration, reqId), without
// headers, cookies or bodies. Health probes are not logged.
const pinoHttp = require("pino-http")
const logger = require("./logger")

const PROBES = new Set(["/healthz", "/readyz"])

module.exports = pinoHttp({
  logger,
  genReqId: (req) => req.id, // set by lib/requestContext's middleware
  autoLogging: { ignore: (req) => PROBES.has(req.url) },
  customLogLevel: (req, res, err) => {
    if (err || res.statusCode >= 500) return "error"
    if (res.statusCode >= 400) return "warn"
    return "info"
  },
  serializers: {
    req: (req) => ({ id: req.id, method: req.method, url: req.url }),
    res: (res) => ({ statusCode: res.statusCode }),
  },
})
