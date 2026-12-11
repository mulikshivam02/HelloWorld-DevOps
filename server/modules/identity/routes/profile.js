// Identity's part of /api/v1/profile. getEnrolledCourses is mounted by the course
// module and instructorDashboard by the payment module (plan §3).
const express = require("express")
const router = express.Router()
const wrap = require("../../../lib/asyncHandler")
const { auth } = require("../../../lib/auth")
const {
  deleteAccount,
  updateProfile,
  getAllUserDetails,
  updateDisplayPicture,
} = require("../controllers/profile")

// ********************************************************************************************************
//                                      Profile routes
// ********************************************************************************************************
// Delet User Account
router.delete("/deleteProfile", auth, wrap(deleteAccount))
router.put("/updateProfile", auth, wrap(updateProfile))
router.get("/getUserDetails", auth, wrap(getAllUserDetails))
router.put("/updateDisplayPicture", auth, wrap(updateDisplayPicture))

module.exports = router
