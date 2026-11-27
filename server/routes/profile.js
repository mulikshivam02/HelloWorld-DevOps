const express = require("express")
const router = express.Router()
const wrap = require("../utils/asyncHandler")
const { auth, isInstructor } = require("../middleware/auth")
const {
  deleteAccount,
  updateProfile,
  getAllUserDetails,
  updateDisplayPicture,
  getEnrolledCourses,
  instructorDashboard,
} = require("../controllers/profile")

// ********************************************************************************************************
//                                      Profile routes
// ********************************************************************************************************
// Delet User Account
router.delete("/deleteProfile", auth, wrap(deleteAccount))
router.put("/updateProfile", auth, wrap(updateProfile))
router.get("/getUserDetails", auth, wrap(getAllUserDetails))
// Get Enrolled Courses
router.get("/getEnrolledCourses", auth, wrap(getEnrolledCourses))
router.put("/updateDisplayPicture", auth, wrap(updateDisplayPicture))
router.get("/instructorDashboard", auth, isInstructor, wrap(instructorDashboard))

module.exports = router
