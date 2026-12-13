const { api } = require("../helpers")

describe("GET /", () => {
  it("reports that the server is up", async () => {
    const res = await api().get("/")
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: true, message: "Your server is up and running ..." })
  })
})
