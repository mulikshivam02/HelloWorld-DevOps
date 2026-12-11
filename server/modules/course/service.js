// The course module's public interface for other modules. Other modules must not
// import course models; they call these functions (later: /internal/courses/*, plan §5).
const Course = require("./models/Course")

const summary = (course) => ({
  id: String(course._id),
  courseName: course.courseName,
  price: course.price,
  status: course.status,
  instructorId: String(course.instructor),
})

// { id, courseName, price, status, instructorId } or null.
exports.getCourseSummary = async (courseId) => {
  const course = await Course.findById(courseId).select("courseName price status instructor")
  return course ? summary(course) : null
}
