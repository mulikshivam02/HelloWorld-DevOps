// The review module's routes under /api/v1/course (plan §3: createRating,
// getAverageRating and getReviews are served by the review service).
const express = require("express")
const router = express.Router()
const wrap = require("../../../lib/asyncHandler")
const { auth, isStudent } = require("../../../lib/auth")
const {
  createRating,
  getAverageRating,
  getAllRatingReview,
} = require("../controllers/review")

// ********************************************************************************************************
//                                      Rating and Review
// ********************************************************************************************************
router.post("/createRating", auth, isStudent, wrap(createRating))
router.get("/getAverageRating", wrap(getAverageRating))
router.get("/getReviews", wrap(getAllRatingReview))

module.exports = router
