const jwt = require("jsonwebtoken")
const request = require("supertest")
const nodemailer = require("nodemailer")

const { createApp } = require("../app")

const app = createApp()

// Signs a token exactly the way the login controller does today.
// Login signs { email, id, role: user.role }; User has no `role` field, so it is undefined
// and dropped from the payload.
function tokenFor(user) {
  return jwt.sign(
    { email: user.email, id: user._id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "24h" }
  )
}

const bearer = (user) => ({ Authorization: `Bearer ${tokenFor(user)}` })

const api = () => request(app)

// Messages "sent" through the nodemailer test double.
async function sentMails() {
  return [...nodemailer.__sent]
}

// Serializes a mongoose doc / ObjectId the way res.json does, for comparisons.
const json = (value) => JSON.parse(JSON.stringify(value))

module.exports = { app, api, tokenFor, bearer, sentMails, json }
