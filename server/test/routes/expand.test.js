// Phase 0 "expand" fields (enrolledCount, ratingAvg, ratingCount) and the new
// GET /api/v1/enrollment/me/:courseId (plan §6, §8).
const enrollmentService = require("../../modules/enrollment/service")
const { api, bearer, flushEvents } = require("../helpers")
const { createStudent, createInstructor, createCourse, createCategory, enroll } = require("../factories")

const details = async (course) =>
  (await api().post("/api/v1/course/getCourseDetails").send({ courseId: String(course._id) })).body.data
    .courseDetails

describe("course expand fields", () => {
  it("default to 0 on a new course", async () => {
    const { course } = await createCourse()
    expect(await details(course)).toMatchObject({ enrolledCount: 0, ratingAvg: 0, ratingCount: 0 })
  })

  it("enrolledCount follows enrollments and account deletion", async () => {
    const { course } = await createCourse()
    const a = await createStudent()
    const b = await createStudent()
    await enrollmentService.enroll({ userId: a._id, courseIds: [String(course._id)] })
    await enrollmentService.enroll({ userId: b._id, courseIds: [String(course._id)] })
    await flushEvents()
    expect((await details(course)).enrolledCount).toBe(2)

    await api().delete("/api/v1/profile/deleteProfile").set(bearer(a))
    await flushEvents()
    expect((await details(course)).enrolledCount).toBe(1)
  })

  it("ratingAvg / ratingCount follow new reviews", async () => {
    const { course } = await createCourse()
    for (const rating of [3, 4]) {
      const student = await createStudent()
      await enroll(student, course)
      await api()
        .post("/api/v1/course/createRating")
        .set(bearer(student))
        .send({ rating, review: "ok", courseId: String(course._id) })
    }
    await flushEvents()
    expect(await details(course)).toMatchObject({ ratingAvg: 3.5, ratingCount: 2 })
  })

  it("are included in getAllCourses, the category page and the instructor's courses", async () => {
    const instructor = await createInstructor()
    const category = await createCategory()
    await createCategory()
    await createCourse({ instructor, category, enrolledCount: 7, ratingAvg: 4.2, ratingCount: 5 })
    const fields = { enrolledCount: 7, ratingAvg: 4.2, ratingCount: 5 }

    const all = await api().get("/api/v1/course/getAllCourses")
    expect(all.body.data[0]).toMatchObject(fields)

    const page = await api()
      .post("/api/v1/course/getCategoryPageDetails")
      .send({ categoryId: String(category._id) })
    expect(page.body.data.selectedCategory.courses[0]).toMatchObject(fields)

    const mine = await api().get("/api/v1/course/getInstructorCourses").set(bearer(instructor))
    expect(mine.body.data[0]).toMatchObject(fields)
  })
})

describe("GET /api/v1/enrollment/me/:courseId", () => {
  it("200 with enrolled:true and the completed lectures for an enrolled student", async () => {
    const { course, subSections } = await createCourse({ lectures: [[60, 60]] })
    const student = await createStudent()
    await enroll(student, course, { completedVideos: [subSections[1]._id] })

    const res = await api().get(`/api/v1/enrollment/me/${course._id}`).set(bearer(student))

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      success: true,
      data: { enrolled: true, completedVideos: [String(subSections[1]._id)] },
    })
  })

  it("200 with enrolled:false for anyone else (instructors included)", async () => {
    const { course, instructor } = await createCourse()
    for (const user of [await createStudent(), instructor]) {
      const res = await api().get(`/api/v1/enrollment/me/${course._id}`).set(bearer(user))
      expect(res.body).toEqual({ success: true, data: { enrolled: false, completedVideos: [] } })
    }
  })

  it("400 for a malformed course id", async () => {
    const student = await createStudent()
    const res = await api().get("/api/v1/enrollment/me/not-an-id").set(bearer(student))
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ success: false, message: "Invalid course id" })
  })

  it("401 without a token", async () => {
    const { course } = await createCourse()
    const res = await api().get(`/api/v1/enrollment/me/${course._id}`)
    expect(res.status).toBe(401)
  })
})
