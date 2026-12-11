// The course module's reactions to other modules' events.
const events = require("../../lib/events")
const Course = require("./models/Course")

const CONSUMER = "course"

// Course.studentsEnroled is a legacy copy of the enrollments, still written in Phase 0
// (expand/contract) and dropped in Phase 5. Nothing reads it for access decisions.
events.subscribe("enrollment.created", CONSUMER, async ({ data }) => {
  await Course.updateOne(
    { _id: data.courseId },
    { $addToSet: { studentsEnroled: data.userId } }
  )
})

events.subscribe("enrollment.revoked", CONSUMER, async ({ data }) => {
  await Course.updateOne(
    { _id: data.courseId },
    { $pull: { studentsEnroled: data.userId } }
  )
})
