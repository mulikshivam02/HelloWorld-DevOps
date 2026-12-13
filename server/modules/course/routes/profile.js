// The course module's part of /api/v1/profile (see controllers/enrolledCourses.js).
const express = require("express")
const router = express.Router()
const wrap = require("../../../lib/asyncHandler")
const { auth } = require("../../../lib/auth")
const { getEnrolledCourses } = require("../controllers/enrolledCourses")

// Get Enrolled Courses
router.get("/getEnrolledCourses", auth, wrap(getEnrolledCourses))

module.exports = router
