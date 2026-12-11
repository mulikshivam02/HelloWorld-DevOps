// The enrollments collection is the source of truth for access (plan Phase 0).
const Course = require("../../modules/course/models/Course")
const User = require("../../modules/identity/models/User")
const Enrollment = require("../../modules/enrollment/models/Enrollment")
const CourseProgress = require("../../modules/enrollment/models/CourseProgress")
const enrollmentService = require("../../modules/enrollment/service")
const { api, bearer, flushEvents } = require("../helpers")
const { createStudent, createCourse, enroll } = require("../factories")

describe("enrollment service", () => {
  it("enroll() is idempotent and publishes enrollment.created once per new enrollment", async () => {
    const student = await createStudent()
    const { course: a } = await createCourse()
    const { course: b } = await createCourse()

    const first = await enrollmentService.enroll({
      userId: student._id,
      courseIds: [String(a._id)],
      orderId: "order_1",
    })
    const second = await enrollmentService.enroll({
      userId: student._id,
      courseIds: [String(a._id), String(b._id)],
      orderId: "order_2",
    })
    await flushEvents()

    expect(first).toEqual([String(a._id)])
    expect(second).toEqual([String(b._id)])
    expect(await Enrollment.countDocuments({ userId: student._id })).toBe(2)
    expect(await CourseProgress.countDocuments({ userId: student._id })).toBe(2)
    // The first order id is kept for the first course.
    expect((await Enrollment.findOne({ courseId: a._id })).orderId).toBe("order_1")
    // enrollment.created keeps the legacy roster in step.
    expect((await Course.findById(a._id)).studentsEnroled.map(String)).toEqual([String(student._id)])
  })

  it("concurrent enrolls of the same pair create one enrollment", async () => {
    const student = await createStudent()
    const { course } = await createCourse()
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        enrollmentService.enroll({ userId: student._id, courseIds: [String(course._id)] })
      )
    )
    expect(results.flat()).toEqual([String(course._id)])
    expect(await Enrollment.countDocuments({ userId: student._id })).toBe(1)
    expect(await CourseProgress.countDocuments({ userId: student._id })).toBe(1)
  })
})

describe("enrollment reads use the enrollments collection", () => {
  it("legacy roster data alone (not yet migrated) does not grant access", async () => {
    const student = await createStudent()
    const { course } = await createCourse({ lectures: [[60]] })
    // Only the legacy fields, as before the phase-0 migration.
    await Course.updateOne({ _id: course._id }, { $push: { studentsEnroled: student._id } })
    await User.updateOne({ _id: student._id }, { $push: { courses: course._id } })

    const full = await api()
      .post("/api/v1/course/getFullCourseDetails")
      .set(bearer(student))
      .send({ courseId: String(course._id) })
    expect(full.status).toBe(403)

    const list = await api().get("/api/v1/profile/getEnrolledCourses").set(bearer(student))
    expect(list.body.data).toEqual([])
  })

  it("getEnrolledCourses lists courses in enrollment order", async () => {
    const student = await createStudent()
    const { course: later } = await createCourse()
    const { course: earlier } = await createCourse()
    await Enrollment.create({ userId: student._id, courseId: later._id, enrolledAt: new Date("2026-02-01") })
    await Enrollment.create({ userId: student._id, courseId: earlier._id, enrolledAt: new Date("2026-01-01") })

    const res = await api().get("/api/v1/profile/getEnrolledCourses").set(bearer(student))
    expect(res.body.data.map((c) => c._id)).toEqual([String(earlier._id), String(later._id)])
  })

  it("deleting an account deletes its enrollments and progress and updates the roster (D9)", async () => {
    const student = await createStudent()
    const { course } = await createCourse()
    await enroll(student, course)

    await api().delete("/api/v1/profile/deleteProfile").set(bearer(student))
    await flushEvents()

    expect(await Enrollment.countDocuments({ userId: student._id })).toBe(0)
    expect(await CourseProgress.countDocuments({ userId: student._id })).toBe(0)
    expect((await Course.findById(course._id)).studentsEnroled).toHaveLength(0)
  })
})
