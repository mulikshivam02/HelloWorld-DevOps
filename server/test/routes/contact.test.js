// Characterization tests for /api/v1/reach/contact.
const nodemailer = require("nodemailer")

const { api, sentMails } = require("../helpers")

const form = {
  email: "visitor@example.test",
  firstname: "Vera",
  lastname: "Visitor",
  message: "Hello there",
  phoneNo: "5550100",
  countrycode: "+91",
}

describe("POST /api/v1/reach/contact", () => {
  it("200 emails a confirmation to the sender", async () => {
    const res = await api().post("/api/v1/reach/contact").send(form)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: true, message: "Email send successfully" })

    const mails = await sentMails()
    expect(mails).toEqual([
      expect.objectContaining({ to: "visitor@example.test", subject: "Your Data send successfully" }),
    ])
    expect(mails[0].html).toContain("Hello there")
  })

  it("still reports success when the mail server fails (mailSender swallows errors)", async () => {
    nodemailer.__sendMail.mockRejectedValueOnce(new Error("smtp down"))
    const res = await api().post("/api/v1/reach/contact").send(form)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: true, message: "Email send successfully" })
  })
})
