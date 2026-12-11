// Characterization tests for ratings/reviews and course progress under /api/v1/course.
const Course = require("../../modules/course/models/Course")
const CourseProgress = require("../../modules/enrollment/models/CourseProgress")
const SubSection = require("../../modules/course/models/Subsection")
const { api, bearer } = require("../helpers")
const { createStudent, createInstructor, createCourse, createReview, enroll } = require("../factories")

describe("POST /api/v1/course/createRating", () => {
  it("201 creates the review and links it to the course", async () => {
    const { course } = await createCourse()
    const student = await createStudent()
    await enroll(student, course)

    const res = await api()
      .post("/api/v1/course/createRating")
      .set(bearer(student))
      .send({ rating: 4, review: "Solid", courseId: String(course._id) })

    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({
      success: true,
      message: "Rating and review created successfully",
      ratingReview: { rating: 4, review: "Solid", course: String(course._id), user: String(student._id) },
    })
    expect((await Course.findById(course._id)).ratingAndReviews.map(String)).toEqual([
      res.body.ratingReview._id,
    ])
  })

  it("404 when the student is not enrolled", async () => {
    const { course } = await createCourse()
    const student = await createStudent()
    const res = await api()
      .post("/api/v1/course/createRating")
      .set(bearer(student))
      .send({ rating: 4, review: "Solid", courseId: String(course._id) })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "Student is not enrolled in this course" })
  })

  it("403 when the student already reviewed the course", async () => {
    const { course } = await createCourse()
    const student = await createStudent()
    await enroll(student, course)
    await createReview({ user: student, course })
    const res = await api()
      .post("/api/v1/course/createRating")
      .set(bearer(student))
      .send({ rating: 2, review: "Again", courseId: String(course._id) })
    expect(res.status).toBe(403)
    expect(res.body).toEqual({ success: false, message: "Course already reviewed by user" })
  })

  it("401 for an instructor", async () => {
    const instructor = await createInstructor()
    const res = await api().post("/api/v1/course/createRating").set(bearer(instructor)).send({})
    expect(res.status).toBe(401)
  })
})

describe("GET /api/v1/course/getAverageRating", () => {
  it("200 averages the course's ratings (courseId in the body)", async () => {
    const { course } = await createCourse()
    for (const rating of [3, 4, 5]) {
      const student = await createStudent()
      await enroll(student, course)
      await createReview({ user: student, course, rating })
    }
    const res = await api().get("/api/v1/course/getAverageRating").send({ courseId: String(course._id) })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: true, averageRating: 4 })
  })

  it("200 with 0 when there are no ratings", async () => {
    const { course } = await createCourse()
    const res = await api().get("/api/v1/course/getAverageRating").send({ courseId: String(course._id) })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: true, averageRating: 0 })
  })
})

describe("GET /api/v1/course/getReviews", () => {
  it("200 lists every review, best first, with reviewer and course name", async () => {
    const { course } = await createCourse()
    const low = await createStudent()
    const high = await createStudent()
    await createReview({ user: low, course, rating: 2 })
    await createReview({ user: high, course, rating: 5 })

    const res = await api().get("/api/v1/course/getReviews")

    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
    expect(res.body.data.map((r) => r.rating)).toEqual([5, 2])
    expect(res.body.data[0]).toMatchObject({
      review: expect.any(String),
      user: { _id: String(high._id), firstName: high.firstName, lastName: high.lastName, image: "" },
      course: { _id: String(course._id), courseName: course.courseName },
    })
  })

  it("never includes reviewer email addresses (§1.5)", async () => {
    const { course } = await createCourse()
    const student = await createStudent()
    await createReview({ user: student, course })
    const res = await api().get("/api/v1/course/getReviews")
    expect(Object.keys(res.body.data[0].user).sort()).toEqual(["_id", "firstName", "image", "lastName"])
  })
})

describe("POST /api/v1/course/updateCourseProgress", () => {
  it("200 marks the lecture as completed", async () => {
    const { course, subSections } = await createCourse({ lectures: [[60, 60]] })
    const student = await createStudent()
    await enroll(student, course)

    const res = await api()
      .post("/api/v1/course/updateCourseProgress")
      .set(bearer(student))
      .send({ courseId: String(course._id), subsectionId: String(subSections[0]._id) })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ message: "Course progress updated" })
    const progress = await CourseProgress.findOne({ userId: student._id, courseID: course._id })
    expect(progress.completedVideos.map(String)).toEqual([String(subSections[0]._id)])
  })

  it("400 when the lecture is already completed", async () => {
    const { course, subSections } = await createCourse({ lectures: [[60]] })
    const student = await createStudent()
    await enroll(student, course, { completedVideos: [subSections[0]._id] })
    const res = await api()
      .post("/api/v1/course/updateCourseProgress")
      .set(bearer(student))
      .send({ courseId: String(course._id), subsectionId: String(subSections[0]._id) })
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ error: "Subsection already completed" })
  })

  it("404 for an unknown lecture", async () => {
    const { course, subSections } = await createCourse({ lectures: [[60]] })
    const student = await createStudent()
    await enroll(student, course)
    await SubSection.deleteOne({ _id: subSections[0]._id })
    const res = await api()
      .post("/api/v1/course/updateCourseProgress")
      .set(bearer(student))
      .send({ courseId: String(course._id), subsectionId: String(subSections[0]._id) })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: "Invalid subsection" })
  })

  it("404 when the student has no progress record (not enrolled)", async () => {
    const { course, subSections } = await createCourse({ lectures: [[60]] })
    const student = await createStudent()
    const res = await api()
      .post("/api/v1/course/updateCourseProgress")
      .set(bearer(student))
      .send({ courseId: String(course._id), subsectionId: String(subSections[0]._id) })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "Course progress Does Not Exist" })
  })

  it("404 for a lecture that belongs to a different course", async () => {
    const { course } = await createCourse({ lectures: [[60]] })
    const { subSections: foreign } = await createCourse({ lectures: [[60]] })
    const student = await createStudent()
    await enroll(student, course)
    const res = await api()
      .post("/api/v1/course/updateCourseProgress")
      .set(bearer(student))
      .send({ courseId: String(course._id), subsectionId: String(foreign[0]._id) })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: "Invalid subsection" })
    const progress = await CourseProgress.findOne({ userId: student._id, courseID: course._id })
    expect(progress.completedVideos).toHaveLength(0)
  })

  it("so lectures from another course cannot unlock a certificate", async () => {
    const { course } = await createCourse({ lectures: [[60]] })
    const { subSections: foreign } = await createCourse({ lectures: [[60]] })
    const student = await createStudent()
    await enroll(student, course)
    await api()
      .post("/api/v1/course/updateCourseProgress")
      .set(bearer(student))
      .send({ courseId: String(course._id), subsectionId: String(foreign[0]._id) })

    const res = await api()
      .post("/api/v1/certificate/generate")
      .set(bearer(student))
      .send({ courseId: String(course._id) })
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ success: false, message: "Course not yet completed (0/1 lectures done)" })
  })
})
