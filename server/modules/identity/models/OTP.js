const mongoose = require("mongoose");

// Pending email-verification codes. The email itself is sent by the notification
// module when the sendotp controller publishes `otp.requested` (models send no email).
const OTPSchema = new mongoose.Schema({
	email: {
		type: String,
		required: true,
	},
	otp: {
		type: String,
		required: true,
	},
	createdAt: {
		type: Date,
		default: Date.now,
		expires: 60 * 5, // The document will be automatically deleted after 5 minutes of its creation time
	},
});

const OTP = mongoose.model("OTP", OTPSchema);

module.exports = OTP;
