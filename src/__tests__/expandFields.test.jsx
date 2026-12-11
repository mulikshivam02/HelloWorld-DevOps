// Phase 0 frontend switch (plan §8): enrollment comes from GET /enrollment/me/:courseId and
// ratings / enrollment counts from the course's ratingAvg, ratingCount and enrolledCount.
import { screen } from "@testing-library/react"

import CourseCard from "../components/core/Catalog/Course_Card"
import CourseDetailsCard from "../components/core/Course/CourseDetailsCard"
import RenderCartCourses from "../components/core/Dashboard/Cart/RenderCartCourses"
import { roundRating } from "../utils/avgRating"
import { renderWithStore } from "../test-utils/renderWithStore"

const course = {
  _id: "c1",
  courseName: "Node Basics",
  thumbnail: "https://example.test/thumb.png",
  price: 499,
  instructions: [],
  instructor: { firstName: "Ada", lastName: "Lovelace" },
  ratingAvg: 4.26,
  ratingCount: 3,
  enrolledCount: 12,
}

const student = { _id: "u1", accountType: "Student", firstName: "S", lastName: "T" }

describe("CourseDetailsCard", () => {
  const renderCard = (props, state) =>
    renderWithStore(
      <CourseDetailsCard
        course={course}
        setConfirmationModal={() => {}}
        handleBuyCourse={() => {}}
        {...props}
      />,
      state
    )

  it("offers 'Go To Course' and no cart button to an enrolled student", () => {
    renderCard({ isEnrolled: true }, { auth: { token: "t" }, profile: { user: student } })
    expect(screen.getByRole("button", { name: "Go To Course" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Add to Cart" })).not.toBeInTheDocument()
  })

  it("offers 'Buy Now' and 'Add to Cart' when not enrolled", () => {
    renderCard({ isEnrolled: false }, { auth: { token: "t" }, profile: { user: student } })
    expect(screen.getByRole("button", { name: "Buy Now" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Add to Cart" })).toBeInTheDocument()
  })

  it("treats a logged-out visitor as not enrolled", () => {
    renderCard({ isEnrolled: true })
    expect(screen.getByRole("button", { name: "Buy Now" })).toBeInTheDocument()
  })

  it("no longer needs course.studentsEnroled", () => {
    expect(course.studentsEnroled).toBeUndefined()
    renderCard({}, { auth: { token: "t" }, profile: { user: student } })
    expect(screen.getByRole("button", { name: "Buy Now" })).toBeInTheDocument()
  })
})

describe("Course_Card (catalog card)", () => {
  it("shows the stored average rating (one decimal) and rating count", () => {
    renderWithStore(<CourseCard course={course} Height="h-10" />)
    expect(screen.getByText("4.3")).toBeInTheDocument()
    expect(screen.getByText("3 Ratings")).toBeInTheDocument()
  })

  it("shows 0 for a course without ratings", () => {
    renderWithStore(<CourseCard course={{ ...course, ratingAvg: 0, ratingCount: 0 }} />)
    expect(screen.getByText("0 Ratings")).toBeInTheDocument()
  })
})

describe("RenderCartCourses", () => {
  it("shows the course's rating and count (not the old hardcoded 4.5)", () => {
    const { container } = renderWithStore(<RenderCartCourses />, { cart: { cart: [course] } })
    expect(container.querySelector(".text-yellow-5")).toHaveTextContent("4.3")
    expect(screen.getByText("3 Ratings")).toBeInTheDocument()
  })

  it("copes with a cart saved before ratingAvg/ratingCount existed", () => {
    const { ratingAvg, ratingCount, ...oldShape } = course
    renderWithStore(<RenderCartCourses />, { cart: { cart: [{ ...oldShape, ratingAndReviews: [] }] } })
    expect(screen.getByText("0 Ratings")).toBeInTheDocument()
  })
})

describe("roundRating", () => {
  it.each([
    [4.26, 4.3],
    [3.5, 3.5],
    [0, 0],
    [undefined, 0],
    ["not a number", 0],
  ])("roundRating(%p) = %p", (input, expected) => {
    expect(roundRating(input)).toBe(expected)
  })
})
