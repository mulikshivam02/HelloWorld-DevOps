// The course module's public interface for other modules. Other modules must not
// import course models; they call these functions (later: /internal/courses/* and
// /internal/subsections/:id, plan §5).
const Course = require("./models/Course")
const Section = require("./models/Section")
const SubSection = require("./models/Subsection")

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

// Purchase info for the given ids, in the same order; null for an unknown id.
// (§5 POST /internal/courses/purchase-info)
exports.getPurchaseInfo = async (courseIds) => {
  const courses = await Course.find({ _id: { $in: courseIds } }).select(
    "courseName price status instructor"
  )
  const byId = new Map(courses.map((course) => [String(course._id), summary(course)]))
  return courseIds.map((id) => byId.get(String(id)) || null)
}

// The instructor's courses for the dashboard: [{ id, courseName, courseDescription, price }].
exports.listInstructorCourses = async (instructorId) => {
  const courses = await Course.find({ instructor: instructorId }).select(
    "courseName courseDescription price"
  )
  return courses.map((course) => ({
    id: String(course._id),
    courseName: course.courseName,
    courseDescription: course.courseDescription,
    price: course.price,
  }))
}

// { id, courseName, instructorId, totalLectures } or null (used for certificates).
exports.getCourseOutline = async (courseId) => {
  const course = await Course.findById(courseId)
    .select("courseName instructor courseContent")
    .populate({ path: "courseContent", select: "subSection" })
  if (!course) return null
  return {
    id: String(course._id),
    courseName: course.courseName,
    instructorId: String(course.instructor),
    totalLectures: course.courseContent.reduce(
      (total, section) => total + section.subSection.length,
      0
    ),
  }
}

// A lecture as seen from a course (§5 GET /internal/subsections/:id?courseId=).
// null when the course or the lecture does not exist; otherwise
// { courseName, belongsToCourse, title, description, videoUrl }.
exports.getLectureForCourse = async (courseId, subSectionId) => {
  const [course, lecture] = await Promise.all([
    Course.findById(courseId).select("courseName courseContent"),
    SubSection.findById(subSectionId).select("title description videoUrl"),
  ])
  if (!course || !lecture) return null
  const belongsToCourse = Boolean(
    await Section.exists({ _id: { $in: course.courseContent }, subSection: subSectionId })
  )
  return {
    courseName: course.courseName,
    belongsToCourse,
    title: lecture.title,
    description: lecture.description,
    videoUrl: lecture.videoUrl,
  }
}

// LEGACY (removed in Phase 4a with Course.ratingAndReviews): keeps the course's review
// list in step while the old field is still returned to clients.
exports.addLegacyReviewRef = async (courseId, reviewId) => {
  await Course.updateOne({ _id: courseId }, { $addToSet: { ratingAndReviews: reviewId } })
}
