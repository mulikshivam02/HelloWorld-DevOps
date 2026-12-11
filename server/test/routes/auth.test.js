// Characterization tests for /api/v1/auth/* and the auth/role middleware.
// They pin today's behaviour. Lines marked BUG describe behaviour that a later
// Phase 0 fix changes on purpose (see MICROSERVICES_PLAN.md §1).
const bcrypt = require("bcrypt")
const jwt = require("jsonwebtoken")
const otpGenerator = require("otp-generator")

const User = require("../../modules/identity/models/User")
const OTP = require("../../modules/identity/models/OTP")
const { api, bearer, tokenFor, legacyTokenFor, sentMails } = require("../helpers")
const { PASSWORD, createUser, createStudent, createInstructor, createOtp } = require("../factories")

describe("POST /api/v1/auth/login", () => {
  it("400 when email or password is missing", async () => {
    const res = await api().post("/api/v1/auth/login").send({ email: "a@example.test" })
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ success: false, message: "Please Fill up All the Required Fields" })
  })

  it("401 for an unknown email", async () => {
    const res = await api()
      .post("/api/v1/auth/login")
      .send({ email: "nobody@example.test", password: PASSWORD })
    expect(res.status).toBe(401)
    expect(res.body).toEqual({
      success: false,
      message: "User is not Registered with Us Please SignUp to Continue",
    })
  })

  it("401 for a wrong password", async () => {
    const user = await createStudent()
    const res = await api().post("/api/v1/auth/login").send({ email: user.email, password: "nope" })
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ success: false, message: "Password is incorrect" })
  })

  it("200 returns token, user (with profile, without secrets) and sets an httpOnly cookie", async () => {
    const user = await createStudent()
    const res = await api().post("/api/v1/auth/login").send({ email: user.email, password: PASSWORD })

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ success: true, message: "User Login Success" })
    expect(typeof res.body.token).toBe("string")
    expect(res.body.user).toMatchObject({
      _id: String(user._id),
      email: user.email,
      accountType: "Student",
    })
    expect(res.body.user).not.toHaveProperty("password")
    // The JWT is returned once, as `token`; the user object no longer repeats it.
    expect(res.body.user).not.toHaveProperty("token")
    expect(res.body.user.additionalDetails).toMatchObject({ about: expect.any(String) })

    const cookie = res.headers["set-cookie"].find((c) => c.startsWith("token="))
    expect(cookie).toMatch(/HttpOnly/)
  })

  it("signs a 24h JWT with { email, id, accountType } (§1.4)", async () => {
    const user = await createInstructor()
    const res = await api().post("/api/v1/auth/login").send({ email: user.email, password: PASSWORD })
    const payload = jwt.verify(res.body.token, process.env.JWT_SECRET)
    expect(payload).toMatchObject({
      email: user.email,
      id: String(user._id),
      accountType: "Instructor",
    })
    expect(payload.exp - payload.iat).toBe(24 * 60 * 60)
  })
})

describe("POST /api/v1/auth/signup", () => {
  const body = (overrides = {}) => ({
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.test",
    password: "Secret123",
    confirmPassword: "Secret123",
    accountType: "Student",
    otp: "123456",
    ...overrides,
  })

  it("403 when a required field is missing", async () => {
    const res = await api().post("/api/v1/auth/signup").send(body({ otp: undefined }))
    expect(res.status).toBe(403)
    expect(res.body).toEqual({ success: false, message: "All Fields are required" })
  })

  it("400 when the passwords do not match", async () => {
    const res = await api().post("/api/v1/auth/signup").send(body({ confirmPassword: "other" }))
    expect(res.status).toBe(400)
    expect(res.body).toEqual({
      success: false,
      message: "Password and Confirm Password do not match. Please try again.",
    })
  })

  it("400 when the user already exists", async () => {
    const existing = await createStudent()
    const res = await api().post("/api/v1/auth/signup").send(body({ email: existing.email }))
    expect(res.status).toBe(400)
    expect(res.body).toEqual({
      success: false,
      message: "User already exists. Please sign in to continue.",
    })
  })

  it("400 when there is no OTP for the email", async () => {
    const res = await api().post("/api/v1/auth/signup").send(body())
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ success: false, message: "The OTP is not valid" })
  })

  it("400 when the OTP does not match the most recent one", async () => {
    await createOtp({ email: "ada@example.test", otp: "123456", createdAt: new Date(Date.now() - 60000) })
    await createOtp({ email: "ada@example.test", otp: "654321" })
    const res = await api().post("/api/v1/auth/signup").send(body({ otp: "123456" }))
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ success: false, message: "The OTP is not valid" })
  })

  it("200 creates the user with a hashed password and an empty profile", async () => {
    await createOtp({ email: "ada@example.test", otp: "123456" })
    const res = await api().post("/api/v1/auth/signup").send(body())

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      success: true,
      message: "User registered successfully",
      user: { firstName: "Ada", lastName: "Lovelace", email: "ada@example.test", accountType: "Student" },
    })
    const stored = await User.findOne({ email: "ada@example.test" })
    expect(await bcrypt.compare("Secret123", stored.password)).toBe(true)
    expect(stored.additionalDetails).toBeDefined()
  })

  it("does not return the password hash", async () => {
    await createOtp({ email: "ada@example.test", otp: "123456" })
    const res = await api().post("/api/v1/auth/signup").send(body())
    expect(res.body.user).not.toHaveProperty("password")
  })

  it("200 for an Instructor account", async () => {
    await createOtp({ email: "ada@example.test", otp: "123456" })
    const res = await api().post("/api/v1/auth/signup").send(body({ accountType: "Instructor" }))
    expect(res.status).toBe(200)
    expect(res.body.user.accountType).toBe("Instructor")
  })

  it.each([["Admin"], [undefined], ["Superuser"]])(
    "400 for accountType %s (only Student or Instructor)",
    async (accountType) => {
      await createOtp({ email: "ada@example.test", otp: "123456" })
      const res = await api().post("/api/v1/auth/signup").send(body({ accountType }))
      expect(res.status).toBe(400)
      expect(res.body).toEqual({
        success: false,
        message: "Account type must be Student or Instructor",
      })
      expect(await User.countDocuments({ email: "ada@example.test" })).toBe(0)
    }
  )
})

describe("POST /api/v1/auth/sendotp", () => {
  it("401 when the email is already registered", async () => {
    const user = await createStudent()
    const res = await api().post("/api/v1/auth/sendotp").send({ email: user.email })
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ success: false, message: "User is Already Registered" })
  })

  it("200 stores a 6-digit OTP and emails it", async () => {
    const res = await api().post("/api/v1/auth/sendotp").send({ email: "new@example.test" })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ success: true, message: "OTP Sent Successfully" })

    const stored = await OTP.findOne({ email: "new@example.test" })
    expect(stored.otp).toMatch(/^\d{6}$/)

    const mails = await sentMails()
    expect(mails).toHaveLength(1)
    expect(mails[0]).toMatchObject({ to: "new@example.test", subject: "Verification Email" })
    expect(mails[0].html).toContain(stored.otp)
  })

  it("does not return the OTP in the response (it only goes to the inbox)", async () => {
    const res = await api().post("/api/v1/auth/sendotp").send({ email: "new@example.test" })
    expect(res.body).toEqual({ success: true, message: "OTP Sent Successfully" })
  })

  it("generates a new OTP when the first one collides with a pending OTP", async () => {
    await createOtp({ email: "someone@example.test", otp: "111111" })
    const generate = jest
      .spyOn(otpGenerator, "generate")
      .mockReturnValueOnce("111111")
      .mockReturnValueOnce("222222")

    const res = await api().post("/api/v1/auth/sendotp").send({ email: "new@example.test" })

    expect(res.status).toBe(200)
    expect(generate).toHaveBeenCalledTimes(2)
    expect((await OTP.findOne({ email: "new@example.test" })).otp).toBe("222222")
  })
})

describe("POST /api/v1/auth/changepassword", () => {
  it("401 when the old password is wrong", async () => {
    const user = await createStudent()
    const res = await api()
      .post("/api/v1/auth/changepassword")
      .set(bearer(user))
      .send({ oldPassword: "wrong", newPassword: "NewPass1" })
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ success: false, message: "The password is incorrect" })
  })

  it("200 updates the password and emails a notification", async () => {
    const user = await createStudent()
    const res = await api()
      .post("/api/v1/auth/changepassword")
      .set(bearer(user))
      .send({ oldPassword: PASSWORD, newPassword: "NewPass1" })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: true, message: "Password updated successfully" })
    const stored = await User.findById(user._id)
    expect(await bcrypt.compare("NewPass1", stored.password)).toBe(true)

    const mails = await sentMails()
    expect(mails).toHaveLength(1)
    expect(mails[0]).toMatchObject({
      to: user.email,
      subject: "Password for your account has been updated",
    })
  })
})

describe("POST /api/v1/auth/reset-password-token", () => {
  it("200 success:false for an unknown email", async () => {
    const res = await api()
      .post("/api/v1/auth/reset-password-token")
      .send({ email: "nobody@example.test" })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      success: false,
      message: "This Email: nobody@example.test is not Registered With Us Enter a Valid Email ",
    })
  })

  it("200 stores a reset token valid for an hour and emails a reset link", async () => {
    const user = await createStudent()
    const before = Date.now()
    const res = await api().post("/api/v1/auth/reset-password-token").send({ email: user.email })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      success: true,
      message: "Email Sent Successfully, Please Check Your Email to Continue Further",
    })
    const stored = await User.findById(user._id)
    expect(stored.token).toMatch(/^[0-9a-f]{40}$/)
    expect(stored.resetPasswordExpires.getTime()).toBeGreaterThanOrEqual(before + 3600000 - 1000)

    const mails = await sentMails()
    expect(mails).toHaveLength(1)
    expect(mails[0]).toMatchObject({ to: user.email, subject: "Password Reset" })
    expect(mails[0].html).toContain(`/update-password/${stored.token}`)
  })

  it("builds the reset link from CLIENT_URL (not a third-party domain)", async () => {
    const user = await createStudent()
    await api().post("/api/v1/auth/reset-password-token").send({ email: user.email })
    const [mail] = await sentMails()
    const { token } = await User.findById(user._id)
    expect(mail.html).toContain(`http://helloworld.test/update-password/${token}`)
    expect(mail.html).not.toContain("vercel.app")
  })

  it("uses the first origin when CLIENT_URL is a list", async () => {
    const previous = process.env.CLIENT_URL
    process.env.CLIENT_URL = "http://helloworld.local/, http://localhost:3000"
    try {
      const user = await createStudent()
      await api().post("/api/v1/auth/reset-password-token").send({ email: user.email })
      const [mail] = await sentMails()
      expect(mail.html).toContain("http://helloworld.local/update-password/")
    } finally {
      process.env.CLIENT_URL = previous
    }
  })
})

describe("POST /api/v1/auth/reset-password", () => {
  const withResetToken = async ({ expiresIn = 3600000 } = {}) => {
    const user = await createStudent()
    await User.updateOne(
      { _id: user._id },
      { token: "a".repeat(40), resetPasswordExpires: Date.now() + expiresIn }
    )
    return user
  }

  it("200 success:false when the passwords do not match", async () => {
    const res = await api()
      .post("/api/v1/auth/reset-password")
      .send({ password: "a", confirmPassword: "b", token: "x" })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: false, message: "Password and Confirm Password Does not Match" })
  })

  it("200 success:false for an unknown token", async () => {
    const res = await api()
      .post("/api/v1/auth/reset-password")
      .send({ password: "a", confirmPassword: "a", token: "unknown" })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: false, message: "Token is Invalid" })
  })

  it("403 for an expired token", async () => {
    await withResetToken({ expiresIn: -1000 })
    const res = await api()
      .post("/api/v1/auth/reset-password")
      .send({ password: "a", confirmPassword: "a", token: "a".repeat(40) })
    expect(res.status).toBe(403)
    expect(res.body).toEqual({
      success: false,
      message: "Token is Expired, Please Regenerate Your Token",
    })
  })

  it("200 sets the new password", async () => {
    const user = await withResetToken()
    const res = await api()
      .post("/api/v1/auth/reset-password")
      .send({ password: "Fresh123", confirmPassword: "Fresh123", token: "a".repeat(40) })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: true, message: "Password Reset Successful" })
    const stored = await User.findById(user._id)
    expect(await bcrypt.compare("Fresh123", stored.password)).toBe(true)
  })
})

describe("auth middleware (via GET /api/v1/profile/getUserDetails)", () => {
  const url = "/api/v1/profile/getUserDetails"

  it("accepts a Bearer token", async () => {
    const user = await createStudent()
    const res = await api().get(url).set(bearer(user))
    expect(res.status).toBe(200)
  })

  it("accepts a token cookie", async () => {
    const user = await createStudent()
    const res = await api().get(url).set("Cookie", `token=${tokenFor(user)}`)
    expect(res.status).toBe(200)
  })

  it("accepts a token in the body", async () => {
    const user = await createStudent()
    const res = await api().get(url).send({ token: tokenFor(user) })
    expect(res.status).toBe(200)
  })

  it("401 for an invalid token", async () => {
    const res = await api().get(url).set("Authorization", "Bearer not-a-jwt")
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ success: false, message: "token is invalid" })
  })

  it("401 'Token Missing' when no token is sent", async () => {
    const res = await api().get(url)
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ success: false, message: "Token Missing" })
  })

  it("accepts a token issued before accountType was added (routes that only need login)", async () => {
    const user = await createStudent()
    const res = await api().get(url).set("Authorization", `Bearer ${legacyTokenFor(user)}`)
    expect(res.status).toBe(200)
  })
})

describe("role middleware (isStudent / isInstructor / isAdmin)", () => {
  it.each([
    ["Student", "/api/v1/course/getInstructorCourses", "This is a Protected Route for Instructor"],
    ["Instructor", "/api/v1/course/createRating", "This is a Protected Route for Students"],
    ["Instructor", "/api/v1/course/createCategory", "This is a Protected Route for Admin"],
  ])("401 when a %s calls %s", async (accountType, url, message) => {
    const user = await createUser({ accountType })
    const req = url.endsWith("getInstructorCourses") ? api().get(url) : api().post(url)
    const res = await req.set(bearer(user))
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ success: false, message })
  })

  it("reads the role from the token, not the database (§1.4)", async () => {
    const user = await createStudent()
    const headers = bearer(user)
    // A role change in the database takes effect at the next login, not mid-session.
    await User.updateOne({ _id: user._id }, { accountType: "Instructor" })
    const res = await api().get("/api/v1/course/getInstructorCourses").set(headers)
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ success: false, message: "This is a Protected Route for Instructor" })
  })

  it("does no database lookup, so a deleted user's unexpired token still passes the role check", async () => {
    const instructor = await createInstructor()
    const headers = bearer(instructor)
    await User.deleteOne({ _id: instructor._id })
    const res = await api().get("/api/v1/course/getInstructorCourses").set(headers)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: true, data: [] })
  })

  it("401 'Session expired' for a token without accountType (issued before this change)", async () => {
    const instructor = await createInstructor()
    const res = await api()
      .get("/api/v1/course/getInstructorCourses")
      .set("Authorization", `Bearer ${legacyTokenFor(instructor)}`)
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ success: false, message: "Session expired, please log in again" })
  })
})
