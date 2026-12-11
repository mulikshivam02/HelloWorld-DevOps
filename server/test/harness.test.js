// Guards the test harness itself: third-party SDKs are doubles, the database is the
// in-memory replica set, and state does not leak between tests.
const mongoose = require("mongoose")
const nodemailer = require("nodemailer")
const Razorpay = require("razorpay")
const { v2: cloudinary } = require("cloudinary")
const genai = require("@google/genai")

const User = require("../modules/identity/models/User")
const { createStudent } = require("./factories")

describe("test harness", () => {
  it("uses test doubles for every third-party SDK", () => {
    expect(nodemailer.__sent).toBeDefined()
    expect(Razorpay.__orders).toBeDefined()
    expect(cloudinary.__reset).toBeDefined()
    expect(genai.__models).toBeDefined()
  })

  it("is connected to the in-memory replica set", async () => {
    expect(mongoose.connection.host).toBe("127.0.0.1")
    const hello = await mongoose.connection.db.admin().command({ hello: 1 })
    expect(hello.setName).toBeDefined()
  })

  it("blocks network access", async () => {
    await expect(fetch("https://example.com")).rejects.toThrow(/Network access is disabled/)
  })

  it("starts each test with empty collections (part 1)", async () => {
    await createStudent()
    expect(await User.countDocuments()).toBe(1)
  })

  it("starts each test with empty collections (part 2)", async () => {
    expect(await User.countDocuments()).toBe(0)
  })
})
