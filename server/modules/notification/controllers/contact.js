const notify = require("../service")
const logger = require("../../../lib/logger")

exports.contactUsController = async (req, res) => {
  const { email, firstname, lastname, message, phoneNo, countrycode } = req.body
  try {
    await notify.sendContactConfirmation({
      email,
      firstname,
      lastname,
      message,
      phoneNo,
      countrycode,
    })
    return res.json({
      success: true,
      message: "Email send successfully",
    })
  } catch (error) {
    logger.error({ err: error }, "Contact form confirmation failed")
    return res.json({
      success: false,
      message: "Something went wrong...",
    })
  }
}
