import { apiConnector } from "../services/apiConnector"
import { getEnrollmentStatus } from "../services/operations/enrollmentAPI"

jest.mock("../services/apiConnector", () => ({ apiConnector: jest.fn() }))

describe("getEnrollmentStatus", () => {
  beforeEach(() => apiConnector.mockReset())

  it("asks GET /enrollment/me/:courseId with the bearer token", async () => {
    apiConnector.mockResolvedValue({
      data: { success: true, data: { enrolled: true, completedVideos: ["s1"] } },
    })

    const status = await getEnrollmentStatus("c1", "tok")

    expect(status).toEqual({ enrolled: true, completedVideos: ["s1"] })
    expect(apiConnector).toHaveBeenCalledWith(
      "GET",
      expect.stringMatching(/\/enrollment\/me\/c1$/),
      null,
      { Authorization: "Bearer tok" }
    )
  })

  it("is 'not enrolled' without a token, and does not call the API", async () => {
    expect(await getEnrollmentStatus("c1", null)).toEqual({ enrolled: false, completedVideos: [] })
    expect(apiConnector).not.toHaveBeenCalled()
  })

  it("is 'not enrolled' when the request fails", async () => {
    apiConnector.mockRejectedValue(new Error("network"))
    expect(await getEnrollmentStatus("c1", "tok")).toEqual({ enrolled: false, completedVideos: [] })
  })
})
