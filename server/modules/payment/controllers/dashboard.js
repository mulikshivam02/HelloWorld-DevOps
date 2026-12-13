// GET /api/v1/profile/instructorDashboard (served by the payment module, plan §3).
const courseService = require("../../course/service")
const enrollmentService = require("../../enrollment/service")
const logger = require("../../../lib/logger")

exports.instructorDashboard = async (req, res) => {
  try {
    const courseDetails = await courseService.listInstructorCourses(req.user.id)
    // Enrollment counts come from the enrollments collection
    const enrolledByCourse = await enrollmentService.countActiveByCourse(
      courseDetails.map((course) => course.id)
    )

    const courseData = courseDetails.map((course) => {
      const totalStudentsEnrolled = enrolledByCourse.get(course.id) || 0
      const totalAmountGenerated = totalStudentsEnrolled * course.price

      // Create a new object with the additional fields
      const courseDataWithStats = {
        _id: course.id,
        courseName: course.courseName,
        courseDescription: course.courseDescription,
        // Include other course properties as needed
        totalStudentsEnrolled,
        totalAmountGenerated,
      }

      return courseDataWithStats
    })

    res.status(200).json({ courses: courseData })
  } catch (error) {
    logger.error({ err: error }, "Request failed")
    res.status(500).json({ message: "Server Error" })
  }
}
