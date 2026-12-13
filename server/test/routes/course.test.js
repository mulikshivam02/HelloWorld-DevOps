// Characterization tests for course CRUD, catalog and details routes under /api/v1/course.
const path = require("path")
const { v2: cloudinary } = require("cloudinary")

const User = require("../../modules/identity/models/User")
const Course = require("../../modules/course/models/Course")
const Category = require("../../modules/course/models/Category")
const Section = require("../../modules/course/models/Section")
const SubSection = require("../../modules/course/models/Subsection")
const Enrollment = require("../../modules/enrollment/models/Enrollment")
const { api, bearer } = require("../helpers")
const {
  createStudent,
  createInstructor,
  createCategory,
  createCourse,
  createReview,
  enroll,
} = require("../factories")

const PNG = path.join(__dirname, "..", "fixtures", "pixel.png")

describe("POST /api/v1/course/createCourse", () => {
  const submit = (user, fields, { thumbnail = true } = {}) => {
    let req = api().post("/api/v1/course/createCourse").set(bearer(user))
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) req = req.field(key, value)
    }
    return thumbnail ? req.attach("thumbnailImage", PNG) : req
  }
  const fields = (category, overrides = {}) => ({
    courseName: "Node Basics",
    courseDescription: "Learn Node",
    whatYouWillLearn: "Streams",
    price: "499",
    tag: JSON.stringify(["node", "js"]),
    category: String(category._id),
    instructions: JSON.stringify(["Install Node"]),
    ...overrides,
  })

  it("200 creates a Draft course and links it to the category", async () => {
    const instructor = await createInstructor()
    const category = await createCategory()
    const res = await submit(instructor, fields(category))

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      success: true,
      message: "Course Created Successfully",
      data: {
        courseName: "Node Basics",
        price: 499,
        tag: ["node", "js"],
        instructions: ["Install Node"],
        status: "Draft",
        instructor: String(instructor._id),
        category: String(category._id),
        thumbnail: expect.stringMatching(/^https:\/\/res\.cloudinary\.test\//),
      },
    })
    const courseId = res.body.data._id
    expect((await Category.findById(category._id)).courses.map(String)).toContain(courseId)
    // The legacy instructor User.courses array is no longer written (courses are found
    // by Course.instructor).
    expect((await User.findById(instructor._id)).courses).toHaveLength(0)
    expect(cloudinary.uploader.upload).toHaveBeenCalledTimes(1)
  })

  it("keeps an explicit status", async () => {
    const instructor = await createInstructor()
    const category = await createCategory()
    const res = await submit(instructor, fields(category, { status: "Published" }))
    expect(res.body.data.status).toBe("Published")
  })

  it("400 when a mandatory field is missing", async () => {
    const instructor = await createInstructor()
    const category = await createCategory()
    const res = await submit(instructor, fields(category, { courseName: undefined }))
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ success: false, message: "All Fields are Mandatory" })
  })

  it("500 when the thumbnail is missing", async () => {
    const instructor = await createInstructor()
    const category = await createCategory()
    const res = await submit(instructor, fields(category), { thumbnail: false })
    expect(res.status).toBe(500)
    expect(res.body).toMatchObject({ success: false, message: "Failed to create course" })
  })

  it("404 for an unknown category", async () => {
    const instructor = await createInstructor()
    const category = await createCategory()
    await Category.deleteOne({ _id: category._id })
    const res = await submit(instructor, fields(category))
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "Category Details Not Found" })
  })

  it("401 for a student", async () => {
    const student = await createStudent()
    const category = await createCategory()
    const res = await submit(student, fields(category))
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ success: false, message: "This is a Protected Route for Instructor" })
  })
})

describe("POST /api/v1/course/editCourse", () => {
  it("200 updates fields (parsing tag/instructions) and returns the populated course", async () => {
    const { course, instructor } = await createCourse({ lectures: [[60]] })
    const res = await api()
      .post("/api/v1/course/editCourse")
      .set(bearer(instructor))
      .send({ courseId: String(course._id), courseName: "Renamed", tag: JSON.stringify(["new"]) })

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      success: true,
      message: "Course updated successfully",
      data: {
        _id: String(course._id),
        courseName: "Renamed",
        tag: ["new"],
        instructor: { _id: String(instructor._id), additionalDetails: { about: expect.any(String) } },
        category: { name: expect.any(String) },
        courseContent: [{ subSection: [{ videoUrl: expect.any(String) }] }],
      },
    })
  })

  it("uploads a new thumbnail when one is sent", async () => {
    const { course, instructor } = await createCourse()
    const res = await api()
      .post("/api/v1/course/editCourse")
      .set(bearer(instructor))
      .field("courseId", String(course._id))
      .attach("thumbnailImage", PNG)
    expect(res.status).toBe(200)
    expect(res.body.data.thumbnail).toMatch(/^https:\/\/res\.cloudinary\.test\//)
  })

  it("400 when trying to republish an archived course (D7)", async () => {
    const { course, instructor } = await createCourse({ status: "Archived" })
    const res = await api()
      .post("/api/v1/course/editCourse")
      .set(bearer(instructor))
      .send({ courseId: String(course._id), status: "Published" })
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ success: false, message: "An archived course cannot be republished" })
    expect((await Course.findById(course._id)).status).toBe("Archived")
  })

  it("404 for an unknown course", async () => {
    const instructor = await createInstructor()
    const { course } = await createCourse({ instructor })
    await Course.deleteOne({ _id: course._id })
    const res = await api()
      .post("/api/v1/course/editCourse")
      .set(bearer(instructor))
      .send({ courseId: String(course._id) })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: "Course not found" })
  })

  it("403 for an instructor who does not own the course (§1.3)", async () => {
    const { course } = await createCourse()
    const intruder = await createInstructor()
    const res = await api()
      .post("/api/v1/course/editCourse")
      .set(bearer(intruder))
      .send({ courseId: String(course._id), courseName: "Hijacked" })
    expect(res.status).toBe(403)
    expect(res.body).toEqual({ success: false, message: "You are not the instructor of this course" })
    expect((await Course.findById(course._id)).courseName).toBe(course.courseName)
  })

  it("ignores fields outside the editable allowlist (instructor, studentsEnroled, ...)", async () => {
    const { course, instructor } = await createCourse()
    const other = await createInstructor()
    const res = await api()
      .post("/api/v1/course/editCourse")
      .set(bearer(instructor))
      .send({
        courseId: String(course._id),
        courseName: "Renamed",
        instructor: String(other._id),
        studentsEnroled: [String(other._id)],
      })
    expect(res.status).toBe(200)
    const stored = await Course.findById(course._id)
    expect(stored.courseName).toBe("Renamed")
    expect(String(stored.instructor)).toBe(String(instructor._id))
    expect(stored.studentsEnroled).toHaveLength(0)
  })

  it("400 for a status other than Draft/Published (archiving is done by deleteCourse)", async () => {
    const { course, instructor } = await createCourse({ status: "Draft" })
    const res = await api()
      .post("/api/v1/course/editCourse")
      .set(bearer(instructor))
      .send({ courseId: String(course._id), status: "Archived" })
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ success: false, message: "Invalid course status" })
  })
})

describe("GET /api/v1/course/getInstructorCourses", () => {
  it("200 lists only the instructor's courses, newest first", async () => {
    const instructor = await createInstructor()
    const { course: older } = await createCourse({ instructor, createdAt: new Date("2025-01-01") })
    const { course: newer } = await createCourse({ instructor, createdAt: new Date("2026-01-01") })
    await createCourse()

    const res = await api().get("/api/v1/course/getInstructorCourses").set(bearer(instructor))

    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
    expect(res.body.data.map((c) => c._id)).toEqual([String(newer._id), String(older._id)])
  })
})

describe("GET /api/v1/course/getAllCourses", () => {
  it("200 lists published courses with a limited set of fields", async () => {
    const { course } = await createCourse({ status: "Published" })
    await createCourse({ status: "Draft" })

    const res = await api().get("/api/v1/course/getAllCourses")

    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
    expect(res.body.data).toHaveLength(1)
    const [listed] = res.body.data
    expect(Object.keys(listed).sort()).toEqual(
      [
        "_id",
        "courseName",
        "instructor",
        "price",
        "ratingAndReviews",
        "thumbnail",
        // Phase 0 expand fields
        "enrolledCount",
        "ratingAvg",
        "ratingCount",
      ].sort()
    )
    expect(listed._id).toBe(String(course._id))
  })

  it("exposes only the instructor's public fields (no email, password hash or reset token)", async () => {
    const instructor = await createInstructor({ token: "reset-token-value" })
    await createCourse({ instructor })
    const res = await api().get("/api/v1/course/getAllCourses")
    expect(Object.keys(res.body.data[0].instructor).sort()).toEqual(
      ["_id", "accountType", "additionalDetails", "firstName", "image", "lastName"].sort()
    )
  })
})

describe("POST /api/v1/course/getCourseDetails", () => {
  it("200 returns the course without video URLs, plus the total duration", async () => {
    const { course, instructor } = await createCourse({ lectures: [[30, 45], [3600]] })
    const reviewer = await createStudent()
    await enroll(reviewer, course)
    await createReview({ user: reviewer, course, rating: 5 })

    const res = await api().post("/api/v1/course/getCourseDetails").send({ courseId: String(course._id) })

    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
    expect(res.body.data.totalDuration).toBe("1h 1m")
    const details = res.body.data.courseDetails
    expect(details).toMatchObject({
      _id: String(course._id),
      instructor: { _id: String(instructor._id), additionalDetails: { about: expect.any(String) } },
      category: { name: expect.any(String) },
      ratingAndReviews: [{ rating: 5 }],
      studentsEnroled: [String(reviewer._id)],
    })
    const lecture = details.courseContent[0].subSection[0]
    expect(lecture.title).toEqual(expect.any(String))
    expect(lecture.videoUrl).toBeUndefined()
  })

  it("200 for a Draft course as well", async () => {
    const { course } = await createCourse({ status: "Draft" })
    const res = await api().post("/api/v1/course/getCourseDetails").send({ courseId: String(course._id) })
    expect(res.status).toBe(200)
  })

  it("400 for an unknown course", async () => {
    const { course } = await createCourse()
    await Course.deleteOne({ _id: course._id })
    const res = await api().post("/api/v1/course/getCourseDetails").send({ courseId: String(course._id) })
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ success: false, message: `Could not find course with id: ${course._id}` })
  })

  it("exposes only the instructor's public fields and profile 'about' (no email, hash or PII)", async () => {
    const instructor = await createInstructor({
      token: "reset-token-value",
      profile: { contactNumber: 5550100, gender: "Female", about: "Teaches things" },
    })
    const { course } = await createCourse({ instructor })
    const res = await api().post("/api/v1/course/getCourseDetails").send({ courseId: String(course._id) })
    const shown = res.body.data.courseDetails.instructor
    expect(Object.keys(shown).sort()).toEqual(
      ["_id", "accountType", "additionalDetails", "firstName", "image", "lastName"].sort()
    )
    expect(shown.additionalDetails).toEqual({
      _id: String(instructor.additionalDetails),
      about: "Teaches things",
    })
  })
})

describe("POST /api/v1/course/getFullCourseDetails", () => {
  it("200 returns video URLs and the caller's completed videos", async () => {
    const { course, subSections } = await createCourse({ lectures: [[60, 60]] })
    const student = await createStudent()
    await enroll(student, course, { completedVideos: [subSections[0]._id] })

    const res = await api()
      .post("/api/v1/course/getFullCourseDetails")
      .set(bearer(student))
      .send({ courseId: String(course._id) })

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      success: true,
      data: {
        courseDetails: { _id: String(course._id) },
        totalDuration: "2m 0s",
        completedVideos: [String(subSections[0]._id)],
      },
    })
    expect(res.body.data.courseDetails.courseContent[0].subSection[0].videoUrl).toEqual(expect.any(String))
  })

  it("200 for the course's instructor (used by the edit page)", async () => {
    const { course, instructor } = await createCourse({ lectures: [[60]] })
    const res = await api()
      .post("/api/v1/course/getFullCourseDetails")
      .set(bearer(instructor))
      .send({ courseId: String(course._id) })
    expect(res.status).toBe(200)
    expect(res.body.data.completedVideos).toEqual([])
    expect(res.body.data.courseDetails.courseContent[0].subSection[0].videoUrl).toEqual(expect.any(String))
  })

  it("403 for a student who is not enrolled (§1.2)", async () => {
    const { course } = await createCourse({ lectures: [[60]] })
    const outsider = await createStudent()
    const res = await api()
      .post("/api/v1/course/getFullCourseDetails")
      .set(bearer(outsider))
      .send({ courseId: String(course._id) })
    expect(res.status).toBe(403)
    expect(res.body).toEqual({ success: false, message: "You are not enrolled in this course" })
  })

  it("403 for another instructor", async () => {
    const { course } = await createCourse({ lectures: [[60]] })
    const res = await api()
      .post("/api/v1/course/getFullCourseDetails")
      .set(bearer(await createInstructor()))
      .send({ courseId: String(course._id) })
    expect(res.status).toBe(403)
  })

  it("400 for an unknown course", async () => {
    const student = await createStudent()
    const { course } = await createCourse()
    await Course.deleteOne({ _id: course._id })
    const res = await api()
      .post("/api/v1/course/getFullCourseDetails")
      .set(bearer(student))
      .send({ courseId: String(course._id) })
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ success: false, message: `Could not find course with id: ${course._id}` })
  })
})

describe("DELETE /api/v1/course/deleteCourse", () => {
  const remove = (user, course) => {
    const req = api().delete("/api/v1/course/deleteCourse")
    return (user ? req.set(bearer(user)) : req).send({ courseId: String(course._id) })
  }

  it("200 hard-deletes a course without enrollments, with its content and category link", async () => {
    const { course, instructor, category, sections, subSections } = await createCourse({
      lectures: [[60, 60]],
    })

    const res = await remove(instructor, course)

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: true, archived: false, message: "Course deleted successfully" })
    expect(await Course.findById(course._id)).toBeNull()
    expect(await Section.countDocuments({ _id: { $in: sections.map((s) => s._id) } })).toBe(0)
    expect(await SubSection.countDocuments({ _id: { $in: subSections.map((s) => s._id) } })).toBe(0)
    expect((await Category.findById(category._id)).courses).toHaveLength(0)
  })

  it("200 archives a course that has enrollments; students keep access (D7)", async () => {
    const { course, instructor, subSections } = await createCourse({ lectures: [[60]] })
    const student = await createStudent()
    await enroll(student, course)

    const res = await remove(instructor, course)

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      success: true,
      archived: true,
      message: "Course archived. Enrolled students keep access",
    })
    const stored = await Course.findById(course._id)
    expect(stored.status).toBe("Archived")
    expect(await SubSection.countDocuments({ _id: subSections[0]._id })).toBe(1)
    expect(await Enrollment.exists({ userId: student._id, courseId: course._id, status: "active" })).toBeTruthy()

    // Hidden from the catalog...
    const catalog = await api().get("/api/v1/course/getAllCourses")
    expect(catalog.body.data).toHaveLength(0)
    // ...but the enrolled student still gets the content.
    const full = await api()
      .post("/api/v1/course/getFullCourseDetails")
      .set(bearer(student))
      .send({ courseId: String(course._id) })
    expect(full.status).toBe(200)
    expect(full.body.data.courseDetails.courseContent[0].subSection[0].videoUrl).toEqual(expect.any(String))
  })

  it("401 without a token", async () => {
    const { course } = await createCourse()
    const res = await remove(null, course)
    expect(res.status).toBe(401)
    expect(await Course.findById(course._id)).not.toBeNull()
  })

  it("401 for a student", async () => {
    const { course } = await createCourse()
    const res = await remove(await createStudent(), course)
    expect(res.status).toBe(401)
    expect(await Course.findById(course._id)).not.toBeNull()
  })

  it("403 for an instructor who does not own the course", async () => {
    const { course } = await createCourse()
    const res = await remove(await createInstructor(), course)
    expect(res.status).toBe(403)
    expect(res.body).toEqual({ success: false, message: "You are not the instructor of this course" })
    expect(await Course.findById(course._id)).not.toBeNull()
  })

  it("404 for an unknown course", async () => {
    const { course, instructor } = await createCourse()
    await Course.deleteOne({ _id: course._id })
    const res = await remove(instructor, course)
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "Course not found" })
  })
})
