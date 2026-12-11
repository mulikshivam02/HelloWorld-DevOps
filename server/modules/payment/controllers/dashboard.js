// GET /api/v1/profile/instructorDashboard (served by the payment module, plan §3).
const Course = require("../../course/models/Course")
const enrollmentService = require("../../enrollment/service")

exports.instructorDashboard = async (req, res) => {
  try {
    const courseDetails = await Course.find({ instructor: req.user.id })
    // Enrollment counts come from the enrollments collection
    const enrolledByCourse = await enrollmentService.countActiveByCourse(
      courseDetails.map((course) => course._id)
    )

    const courseData = courseDetails.map((course) => {
      const totalStudentsEnrolled = enrolledByCourse.get(String(course._id)) || 0
      const totalAmountGenerated = totalStudentsEnrolled * course.price

      // Create a new object with the additional fields
      const courseDataWithStats = {
        _id: course._id,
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
    console.error(error)
    res.status(500).json({ message: "Server Error" })
  }
}
