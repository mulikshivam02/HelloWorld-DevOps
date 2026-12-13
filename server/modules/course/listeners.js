// The course module's reactions to other modules' events.
const events = require("../../lib/events")
const Course = require("./models/Course")
const enrollmentService = require("../enrollment/service")

const CONSUMER = "course"

// Recounted rather than incremented, so a repeated or reordered event cannot skew it.
async function refreshEnrolledCount(courseId) {
  const enrolledCount = await enrollmentService.countActive(courseId)
  await Course.updateOne({ _id: courseId }, { enrolledCount })
}

// Course.studentsEnroled is a legacy copy of the enrollments, still written in Phase 0
// (expand/contract) and dropped in Phase 5. Nothing reads it for access decisions.
events.subscribe("enrollment.created", CONSUMER, async ({ data }) => {
  await Course.updateOne(
    { _id: data.courseId },
    { $addToSet: { studentsEnroled: data.userId } }
  )
  await refreshEnrolledCount(data.courseId)
})

events.subscribe("enrollment.revoked", CONSUMER, async ({ data }) => {
  await Course.updateOne(
    { _id: data.courseId },
    { $pull: { studentsEnroled: data.userId } }
  )
  await refreshEnrolledCount(data.courseId)
})

events.subscribe("rating.summary_changed", CONSUMER, async ({ data }) => {
  await Course.updateOne(
    { _id: data.courseId },
    { ratingAvg: data.ratingAvg, ratingCount: data.ratingCount }
  )
})
