// CLIENT_URL is the frontend origin, or a comma-separated list of origins (all allowed
// by CORS). Links we send out (password reset, certificate verification) use the first.
function clientOrigins() {
  return (process.env.CLIENT_URL || "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean)
}

function primaryClientUrl() {
  return clientOrigins()[0] || "http://helloworld.local"
}

module.exports = { clientOrigins, primaryClientUrl }
