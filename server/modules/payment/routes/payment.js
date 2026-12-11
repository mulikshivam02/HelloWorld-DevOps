// Import the required modules
const express = require("express")
const router = express.Router()
const wrap = require("../../../lib/asyncHandler")
const {
  capturePayment,
  // verifySignature,
  verifyPayment,
  sendPaymentSuccessEmail,
} = require("../controllers/payments")
const { auth, isInstructor, isStudent, isAdmin } = require("../../../lib/auth")
router.post("/capturePayment", auth, isStudent, wrap(capturePayment))
router.post("/verifyPayment", auth, isStudent, wrap(verifyPayment))
router.post(
  "/sendPaymentSuccessEmail",
  auth,
  isStudent,
  wrap(sendPaymentSuccessEmail)
)
// router.post("/verifySignature", verifySignature)

module.exports = router
