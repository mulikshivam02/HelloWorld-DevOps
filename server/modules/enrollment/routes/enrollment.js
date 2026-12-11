// /api/v1/enrollment/* (plan §6; served by the enrollment service from Phase 4b).
const express = require("express")
const router = express.Router()
const wrap = require("../../../lib/asyncHandler")
const { auth } = require("../../../lib/auth")
const { getMyEnrollment } = require("../controllers/enrollment")

router.get("/me/:courseId", auth, wrap(getMyEnrollment))

module.exports = router
