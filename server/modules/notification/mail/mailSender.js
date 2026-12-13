const nodemailer = require("nodemailer")
const logger = require("../../../lib/logger")

const mailSender = async (email, title, body) => {
  try {
    let transporter = nodemailer.createTransport({
      host: process.env.MAIL_HOST,
      auth: {
        user: process.env.MAIL_USER,
        pass: process.env.MAIL_PASS,
      },
      secure: false,
    })

    let info = await transporter.sendMail({
      from: `"HelloWorld | CodeHelp" <${process.env.MAIL_USER}>`, // sender address
      to: `${email}`, // list of receivers
      subject: `${title}`, // Subject line
      html: `${body}`, // html body
    })
    return info
  } catch (error) {
    // As before, a failed send is reported to the caller as a string, not thrown.
    logger.error({ err: error, subject: title }, "Sending email failed")
    return error.message
  }
}

module.exports = mailSender
