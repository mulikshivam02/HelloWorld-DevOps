// Ownership checks for instructor-only course routes (§1.3): the caller must be the
// course's instructor, and the section / lecture they name must belong to that course.
const Course = require("../models/Course")
const Section = require("../models/Section")

class OwnershipError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const NOT_OWNER = "You are not the instructor of this course"

function assertInstructor(course, userId) {
  if (String(course.instructor) !== String(userId)) {
    throw new OwnershipError(403, NOT_OWNER)
  }
}

// The course must exist and belong to the caller.
async function assertCourseOwner(courseId, userId) {
  const course = await Course.findById(courseId)
  if (!course) throw new OwnershipError(404, "Course not found")
  assertInstructor(course, userId)
  return course
}

// The section must belong to a course the caller owns (to `courseId` when given).
async function assertSectionOwner(sectionId, userId, courseId) {
  if (courseId) {
    const course = await assertCourseOwner(courseId, userId)
    if (!course.courseContent.some((id) => String(id) === String(sectionId))) {
      throw new OwnershipError(404, "Section not found")
    }
    return course
  }
  const course = await Course.findOne({ courseContent: sectionId })
  if (!course) throw new OwnershipError(404, "Section not found")
  assertInstructor(course, userId)
  return course
}

// The lecture must belong to the section, and the section to a course the caller owns.
async function assertSubSectionOwner(sectionId, subSectionId, userId) {
  const course = await assertSectionOwner(sectionId, userId)
  const section = await Section.findById(sectionId)
  if (!section || !section.subSection.some((id) => String(id) === String(subSectionId))) {
    throw new OwnershipError(404, "SubSection not found")
  }
  return { course, section }
}

// Sends the JSON error for an OwnershipError; returns false for any other error.
function sendOwnershipError(res, error) {
  if (!(error instanceof OwnershipError)) return false
  res.status(error.status).json({ success: false, message: error.message })
  return true
}

module.exports = {
  OwnershipError,
  assertCourseOwner,
  assertSectionOwner,
  assertSubSectionOwner,
  sendOwnershipError,
}
