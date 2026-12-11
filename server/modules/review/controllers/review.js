const RatingAndReview = require("../models/RatingandReview")
const courseService = require("../../course/service")
const enrollmentService = require("../../enrollment/service")
const events = require("../../../lib/events")
const mongoose = require("mongoose")
const logger = require("../../../lib/logger")

// { ratingAvg, ratingCount } over all reviews of the course
async function ratingSummary(courseId) {
  const [result] = await RatingAndReview.aggregate([
    { $match: { course: new mongoose.Types.ObjectId(String(courseId)) } },
    { $group: { _id: null, ratingAvg: { $avg: "$rating" }, ratingCount: { $sum: 1 } } },
  ])
  return { ratingAvg: result?.ratingAvg ?? 0, ratingCount: result?.ratingCount ?? 0 }
}

// Create a new rating and review
exports.createRating = async (req, res) => {
  try {
    const userId = req.user.id
    const { rating, review, courseId } = req.body

    // Check if the user is enrolled in the course
    if (!(await enrollmentService.isEnrolled(userId, courseId))) {
      return res.status(404).json({
        success: false,
        message: "Student is not enrolled in this course",
      })
    }

    // Check if the user has already reviewed the course
    const alreadyReviewed = await RatingAndReview.findOne({
      user: userId,
      course: courseId,
    })

    if (alreadyReviewed) {
      return res.status(403).json({
        success: false,
        message: "Course already reviewed by user",
      })
    }

    // Create a new rating and review
    const ratingReview = await RatingAndReview.create({
      rating,
      review,
      course: courseId,
      user: userId,
    })

    // Keep the course's legacy review list in step (removed in Phase 4a)
    await courseService.addLegacyReviewRef(courseId, ratingReview._id)

    // The course module stores ratingAvg / ratingCount from this event
    const { ratingAvg, ratingCount } = await ratingSummary(courseId)
    events.publish(
      "rating.summary_changed",
      { courseId: String(courseId), ratingAvg, ratingCount },
      { producer: "review" }
    )

    return res.status(201).json({
      success: true,
      message: "Rating and review created successfully",
      ratingReview,
    })
  } catch (error) {
    logger.error({ err: error }, "Request failed")
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: error.message,
    })
  }
}

// Get the average rating for a course
exports.getAverageRating = async (req, res) => {
  try {
    const courseId = req.body.courseId

    // Calculate the average rating using the MongoDB aggregation pipeline
    const result = await RatingAndReview.aggregate([
      {
        $match: {
          course: new mongoose.Types.ObjectId(courseId), // Convert courseId to ObjectId
        },
      },
      {
        $group: {
          _id: null,
          averageRating: { $avg: "$rating" },
        },
      },
    ])

    if (result.length > 0) {
      return res.status(200).json({
        success: true,
        averageRating: result[0].averageRating,
      })
    }

    // If no ratings are found, return 0 as the default rating
    return res.status(200).json({ success: true, averageRating: 0 })
  } catch (error) {
    logger.error({ err: error }, "Request failed")
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve the rating for the course",
      error: error.message,
    })
  }
}

// Get all rating and reviews
exports.getAllRatingReview = async (req, res) => {
  try {
    const allReviews = await RatingAndReview.find({})
      .sort({ rating: "desc" })
      .populate({
        path: "user",
        // Public endpoint: never return reviewer email addresses (§1.5)
        select: "firstName lastName image",
      })
      .populate({
        path: "course",
        select: "courseName", //Specify the fields you want to populate from the "Course" model
      })
      .exec()

    res.status(200).json({
      success: true,
      data: allReviews,
    })
  } catch (error) {
    logger.error({ err: error }, "Request failed")
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve the rating and review for the course",
      error: error.message,
    })
  }
}
