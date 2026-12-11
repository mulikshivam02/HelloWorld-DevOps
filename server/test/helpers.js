const jwt = require("jsonwebtoken")
const request = require("supertest")
const nodemailer = require("nodemailer")

const { createApp } = require("../app")
const events = require("../lib/events")

const app = createApp()

// Signs a token exactly the way the login controller does.
function tokenFor(user) {
  return jwt.sign(
    { email: user.email, id: user._id, accountType: user.accountType },
    process.env.JWT_SECRET,
    { expiresIn: "24h" }
  )
}

// A token issued before accountType was added to the payload ({ email, id } only).
function legacyTokenFor(user) {
  return jwt.sign({ email: user.email, id: user._id }, process.env.JWT_SECRET, {
    expiresIn: "24h",
  })
}

const bearer = (user) => ({ Authorization: `Bearer ${tokenFor(user)}` })

const api = () => request(app)

// Waits for every in-process event listener to finish (they run after the response).
const flushEvents = () => events.flush()

// Messages "sent" through the nodemailer test double, once all listeners are done.
async function sentMails() {
  await flushEvents()
  return [...nodemailer.__sent]
}

// Serializes a mongoose doc / ObjectId the way res.json does, for comparisons.
const json = (value) => JSON.parse(JSON.stringify(value))

// Retries an assertion until it passes, for work a handler does after responding.
async function eventually(assertion, { timeout = 2000, interval = 20 } = {}) {
  const deadline = Date.now() + timeout
  for (;;) {
    try {
      return await assertion()
    } catch (error) {
      if (Date.now() > deadline) throw error
      await new Promise((resolve) => setTimeout(resolve, interval))
    }
  }
}

module.exports = {
  app,
  api,
  tokenFor,
  legacyTokenFor,
  bearer,
  sentMails,
  flushEvents,
  json,
  eventually,
}
