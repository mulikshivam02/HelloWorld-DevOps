// The notification module is the only place that sends email (plan Phase 0 exit
// criterion). Other modules publish events (see listeners.js); the contact form,
// which belongs to this module, calls sendContactConfirmation directly.
const mailSender = require("./mail/mailSender")
const otpTemplate = require("./mail/templates/emailVerificationTemplate")
const { passwordUpdated } = require("./mail/templates/passwordUpdate")
const { courseEnrollmentEmail } = require("./mail/templates/courseEnrollmentEmail")
const { paymentSuccessEmail } = require("./mail/templates/paymentSuccessEmail")
const { contactUsEmail } = require("./mail/templates/contactFormRes")

const fullName = (user) => `${user.firstName} ${user.lastName}`

exports.sendOtp = (email, otp) => mailSender(email, "Verification Email", otpTemplate(otp))

exports.sendPasswordChanged = (user) =>
  mailSender(
    user.email,
    "Password for your account has been updated",
    passwordUpdated(user.email, `Password updated successfully for ${fullName(user)}`)
  )

exports.sendPasswordReset = (email, resetUrl) =>
  mailSender(
    email,
    "Password Reset",
    `Your Link for email verification is ${resetUrl}. Please click this url to reset your password.`
  )

exports.sendEnrollmentConfirmation = (user, courseName) =>
  mailSender(
    user.email,
    `Successfully Enrolled into ${courseName}`,
    courseEnrollmentEmail(courseName, fullName(user))
  )

// amount is in the smallest currency unit (paise), as Razorpay reports it.
exports.sendPaymentReceipt = (user, { amount, orderId, razorpayPaymentId }) =>
  mailSender(
    user.email,
    "Payment Received",
    paymentSuccessEmail(fullName(user), amount / 100, orderId, razorpayPaymentId)
  )

exports.sendContactConfirmation = ({ email, firstname, lastname, message, phoneNo, countrycode }) =>
  mailSender(
    email,
    "Your Data send successfully",
    contactUsEmail(email, firstname, lastname, message, phoneNo, countrycode)
  )
