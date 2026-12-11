// Import the required modules
const express = require("express")
const router = express.Router()
const wrap = require("../../../lib/asyncHandler")

// Import the required controllers and middleware functions
const {
  login,
  signup,
  sendotp,
  changePassword,
} = require("../controllers/auth")
const {
  resetPasswordToken,
  resetPassword,
} = require("../controllers/resetPassword")

const { auth } = require("../../../lib/auth")

// Routes for Login, Signup, and Authentication

// ********************************************************************************************************
//                                      Authentication routes
// ********************************************************************************************************

// Route for user login
router.post("/login", wrap(login))

// Route for user signup
router.post("/signup", wrap(signup))

// Route for sending OTP to the user's email
router.post("/sendotp", wrap(sendotp))

// Route for Changing the password
router.post("/changepassword", auth, wrap(changePassword))

// ********************************************************************************************************
//                                      Reset Password
// ********************************************************************************************************

// Route for generating a reset password token
router.post("/reset-password-token", wrap(resetPasswordToken))

// Route for resetting user's password after verification
router.post("/reset-password", wrap(resetPassword))

// Export the router for use in the main application
module.exports = router
