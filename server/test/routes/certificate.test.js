// Characterization tests for /api/v1/certificate/*.
const Certificate = require("../../modules/certificate/models/Certificate")
const Course = require("../../modules/course/models/Course")
const { api, bearer } = require("../helpers")
const {
  createStudent,
  createInstructor,
  createCourse,
  createCertificate,
  enroll,
} = require("../factories")

// Collects a binary response body into a Buffer.
const binary = (res, callback) => {
  const chunks = []
  res.on("data", (chunk) => chunks.push(chunk))
  res.on("end", () => callback(null, Buffer.concat(chunks)))
}

const generate = (user, body) =>
  api().post("/api/v1/certificate/generate").set(bearer(user)).send(body).buffer(true).parse(binary)

async function completedCourse() {
  const instructor = await createInstructor({ firstName: "alan", lastName: "TURING" })
  const { course, subSections } = await createCourse({ instructor, lectures: [[60, 60]] })
  const student = await createStudent({ firstName: "ada", lastName: "LOVELACE" })
  await enroll(student, course, { completedVideos: subSections.map((s) => s._id) })
  return { course, student }
}

describe("POST /api/v1/certificate/generate", () => {
  it("200 streams a PDF and records a certificate with title-cased names", async () => {
    const { course, student } = await completedCourse()
    const res = await generate(student, { courseId: String(course._id) })

    expect(res.status).toBe(200)
    expect(res.headers["content-type"]).toBe("application/pdf")
    expect(res.headers["content-disposition"]).toBe(
      `attachment; filename="certificate-${course.courseName.replace(/\s+/g, "-")}.pdf"`
    )
    expect(res.body.subarray(0, 5).toString()).toBe("%PDF-")

    const certificate = await Certificate.findOne({ user: student._id, course: course._id })
    expect(certificate).toMatchObject({
      studentName: "Ada Lovelace",
      courseName: course.courseName,
      instructorName: "Alan Turing",
    })
    expect(certificate.verificationCode).toMatch(/^[0-9A-F]{12}$/)
  })

  it("reuses the existing certificate on a second request", async () => {
    const { course, student } = await completedCourse()
    await generate(student, { courseId: String(course._id) })
    await generate(student, { courseId: String(course._id) })
    expect(await Certificate.countDocuments({ user: student._id, course: course._id })).toBe(1)
  })

  it("400 without a courseId", async () => {
    const student = await createStudent()
    const res = await api().post("/api/v1/certificate/generate").set(bearer(student)).send({})
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ success: false, message: "Course ID is required" })
  })

  it("404 for an unknown course", async () => {
    const student = await createStudent()
    const { course } = await createCourse()
    await Course.deleteOne({ _id: course._id })
    const res = await api()
      .post("/api/v1/certificate/generate")
      .set(bearer(student))
      .send({ courseId: String(course._id) })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "Course not found" })
  })

  it("403 when not enrolled", async () => {
    const student = await createStudent()
    const { course } = await createCourse({ lectures: [[60]] })
    const res = await api()
      .post("/api/v1/certificate/generate")
      .set(bearer(student))
      .send({ courseId: String(course._id) })
    expect(res.status).toBe(403)
    expect(res.body).toEqual({ success: false, message: "You are not enrolled in this course" })
  })

  it("400 when the course has no lectures", async () => {
    const student = await createStudent()
    const { course } = await createCourse()
    await enroll(student, course)
    const res = await api()
      .post("/api/v1/certificate/generate")
      .set(bearer(student))
      .send({ courseId: String(course._id) })
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ success: false, message: "This course has no content" })
  })

  it("400 while lectures are still incomplete", async () => {
    const student = await createStudent()
    const { course, subSections } = await createCourse({ lectures: [[60, 60]] })
    await enroll(student, course, { completedVideos: [subSections[0]._id] })
    const res = await api()
      .post("/api/v1/certificate/generate")
      .set(bearer(student))
      .send({ courseId: String(course._id) })
    expect(res.status).toBe(400)
    expect(res.body).toEqual({
      success: false,
      message: "Course not yet completed (1/2 lectures done)",
    })
  })
})

describe("GET /api/v1/certificate/verify/:code", () => {
  it("200 returns the public certificate details", async () => {
    const student = await createStudent()
    const { course } = await createCourse()
    const certificate = await createCertificate({ user: student, course })

    const res = await api().get(`/api/v1/certificate/verify/${certificate.verificationCode}`)

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      valid: true,
      studentName: certificate.studentName,
      courseName: certificate.courseName,
      instructorName: certificate.instructorName,
      issuedDate: certificate.issuedDate.toISOString(),
    })
  })

  it("404 for an unknown code", async () => {
    const res = await api().get("/api/v1/certificate/verify/NOPE")
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ valid: false, message: "No certificate found for this code" })
  })
})
