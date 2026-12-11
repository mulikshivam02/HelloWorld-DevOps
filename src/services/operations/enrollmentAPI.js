import { apiConnector } from "../apiConnector"
import { enrollmentEndpoints } from "../apis"

const { ENROLLMENT_STATUS_API } = enrollmentEndpoints

const NOT_ENROLLED = { enrolled: false, completedVideos: [] }

// Whether the logged-in user is enrolled in the course (replaces checking
// course.studentsEnroled on the client). Quiet: no toasts, "not enrolled" on errors.
export const getEnrollmentStatus = async (courseId, token) => {
  if (!token || !courseId) return NOT_ENROLLED
  try {
    const response = await apiConnector(
      "GET",
      `${ENROLLMENT_STATUS_API}/${courseId}`,
      null,
      { Authorization: `Bearer ${token}` }
    )
    if (!response?.data?.success) return NOT_ENROLLED
    return response.data.data
  } catch (error) {
    console.log("ENROLLMENT_STATUS_API API ERROR............", error)
    return NOT_ENROLLED
  }
}
