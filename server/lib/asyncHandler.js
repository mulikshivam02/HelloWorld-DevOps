// Express 4 does not catch errors from async handlers: a rejected promise becomes an
// unhandled rejection, which crashes the process. Wrapping a handler forwards the error
// to the error middleware in app.js instead.
module.exports = function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next)
  }
}
