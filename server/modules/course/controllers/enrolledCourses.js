// GET /api/v1/profile/getEnrolledCourses
// Composes course content with the student's progress. It lives in the course module
// until the enrollment module has its own course projection (plan Phase 4b), so that
// the enrollment module never has to call the course module.
const Course = require("../models/Course")
const enrollmentService = require("../../enrollment/service")
const { convertSecondsToDuration } = require("../../../lib/secToDuration")

exports.getEnrolledCourses = async (req, res) => {
  try {
    const userId = req.user.id

    // Enrollments are the source of truth (User.courses is no longer read).
    const courseIds = await enrollmentService.listEnrolledCourseIds(userId)
    const [courseDocs, completedByCourse] = await Promise.all([
      Course.find({ _id: { $in: courseIds } })
        .populate({
          path: "courseContent",
          populate: {
            path: "subSection",
          },
        })
        .exec(),
      enrollmentService.getCompletedVideosByCourse(userId, courseIds),
    ])

    // Same order as before: oldest enrollment first.
    const byId = new Map(courseDocs.map((course) => [String(course._id), course]))
    const courses = courseIds
      .filter((id) => byId.has(id))
      .map((id) => byId.get(id).toObject())

    for (const course of courses) {
      let totalDurationInSeconds = 0
      let SubsectionLength = 0
      for (const section of course.courseContent) {
        totalDurationInSeconds += section.subSection.reduce(
          (acc, curr) => acc + parseInt(curr.timeDuration),
          0
        )
        course.totalDuration = convertSecondsToDuration(totalDurationInSeconds)
        SubsectionLength += section.subSection.length
      }
      const completedCount = (completedByCourse.get(String(course._id)) || []).length
      if (SubsectionLength === 0) {
        course.progressPercentage = 100
      } else {
        // To make it up to 2 decimal point
        const multiplier = Math.pow(10, 2)
        course.progressPercentage =
          Math.round((completedCount / SubsectionLength) * 100 * multiplier) / multiplier
      }
    }

    return res.status(200).json({
      success: true,
      data: courses,
    })
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    })
  }
}
