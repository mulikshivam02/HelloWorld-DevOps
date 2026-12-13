// Test double for nodemailer: records every message instead of sending it.
// Used automatically by Jest for require("nodemailer").
const sent = []

const sendMail = jest.fn(async (message) => {
  sent.push(message)
  return { response: "250 OK (test double)", messageId: `<test-${sent.length}@example.test>` }
})

const createTransport = jest.fn(() => ({ sendMail }))

module.exports = {
  createTransport,
  __sent: sent,
  __sendMail: sendMail,
  __reset() {
    sent.length = 0
    sendMail.mockReset()
    sendMail.mockImplementation(async (message) => {
      sent.push(message)
      return { response: "250 OK (test double)", messageId: `<test-${sent.length}@example.test>` }
    })
  },
}
