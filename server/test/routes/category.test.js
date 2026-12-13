// Characterization tests for category routes under /api/v1/course.
const Category = require("../../modules/course/models/Category")
const { api, bearer } = require("../helpers")
const {
  createStudent,
  createInstructor,
  createAdmin,
  createCategory,
  createCourse,
  createReview,
  enroll,
} = require("../factories")

describe("POST /api/v1/course/createCategory", () => {
  it("200 for an admin", async () => {
    const admin = await createAdmin()
    const res = await api()
      .post("/api/v1/course/createCategory")
      .set(bearer(admin))
      .send({ name: "Web", description: "Web development" })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: true, message: "Categorys Created Successfully" })
    expect(await Category.findOne({ name: "Web" })).not.toBeNull()
  })

  it("400 without a name", async () => {
    const admin = await createAdmin()
    const res = await api().post("/api/v1/course/createCategory").set(bearer(admin)).send({})
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ success: false, message: "All fields are required" })
  })

  it("401 for an instructor", async () => {
    const instructor = await createInstructor()
    const res = await api()
      .post("/api/v1/course/createCategory")
      .set(bearer(instructor))
      .send({ name: "Web" })
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ success: false, message: "This is a Protected Route for Admin" })
  })
})

describe("GET /api/v1/course/showAllCategories", () => {
  it("200 lists every category", async () => {
    const a = await createCategory()
    const b = await createCategory()
    const res = await api().get("/api/v1/course/showAllCategories")
    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
    expect(res.body.data.map((c) => c._id).sort()).toEqual([String(a._id), String(b._id)].sort())
  })
})

describe("POST /api/v1/course/getCategoryPageDetails", () => {
  it("200 returns published courses of the category, another category and the top courses", async () => {
    const selected = await createCategory()
    const other = await createCategory()
    const { course: published } = await createCourse({ category: selected, status: "Published" })
    await createCourse({ category: selected, status: "Draft" })
    const { course: elsewhere } = await createCourse({ category: other, status: "Published" })
    const reviewer = await createStudent()
    await enroll(reviewer, published)
    await createReview({ user: reviewer, course: published, rating: 3 })

    const res = await api()
      .post("/api/v1/course/getCategoryPageDetails")
      .send({ categoryId: String(selected._id) })

    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
    const { selectedCategory, differentCategory, mostSellingCourses } = res.body.data
    expect(selectedCategory._id).toBe(String(selected._id))
    expect(selectedCategory.courses.map((c) => c._id)).toEqual([String(published._id)])
    expect(selectedCategory.courses[0].ratingAndReviews).toEqual([expect.objectContaining({ rating: 3 })])
    expect(differentCategory._id).toBe(String(other._id))
    expect(differentCategory.courses.map((c) => c._id)).toEqual([String(elsewhere._id)])
    expect(mostSellingCourses.map((c) => c._id).sort()).toEqual(
      [String(published._id), String(elsewhere._id)].sort()
    )
  })

  it("404 for an unknown category", async () => {
    const category = await createCategory()
    await Category.deleteOne({ _id: category._id })
    const res = await api()
      .post("/api/v1/course/getCategoryPageDetails")
      .send({ categoryId: String(category._id) })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "Category not found" })
  })

  it("404 when the category has no published courses", async () => {
    const category = await createCategory()
    await createCategory()
    await createCourse({ category, status: "Draft" })
    const res = await api()
      .post("/api/v1/course/getCategoryPageDetails")
      .send({ categoryId: String(category._id) })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "No courses found for the selected category." })
  })

  it("500 when there is no other category to suggest", async () => {
    const category = await createCategory()
    await createCourse({ category })
    const res = await api()
      .post("/api/v1/course/getCategoryPageDetails")
      .send({ categoryId: String(category._id) })
    expect(res.status).toBe(500)
    expect(res.body).toMatchObject({ success: false, message: "Internal server error" })
  })
})
