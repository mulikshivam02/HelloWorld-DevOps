// The payment module's part of /api/v1/profile (plan §3).
const express = require("express")
const router = express.Router()
const wrap = require("../../../lib/asyncHandler")
const { auth, isInstructor } = require("../../../lib/auth")
const { instructorDashboard } = require("../controllers/dashboard")

router.get("/instructorDashboard", auth, isInstructor, wrap(instructorDashboard))

module.exports = router
