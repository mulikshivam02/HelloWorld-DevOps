// Runs before every test file, before any app code is loaded.
// Every variable the app reads gets a dummy value here, so a developer's real
// server/.env or shell environment can never leak into a test run.
Object.assign(process.env, {
  NODE_ENV: "test",
  LOG_LEVEL: "silent",
  PORT: "0",
  MONGODB_URL: process.env.MONGO_TEST_URI || "mongodb://127.0.0.1:1/unused",
  JWT_SECRET: "test-jwt-secret",
  CLOUD_NAME: "test-cloud",
  API_KEY: "test-cloudinary-key",
  API_SECRET: "test-cloudinary-secret",
  FOLDER_NAME: "test-folder",
  MAIL_HOST: "smtp.invalid",
  MAIL_USER: "noreply@example.test",
  MAIL_PASS: "test-mail-pass",
  RAZORPAY_KEY: "rzp_test_key",
  RAZORPAY_SECRET: "rzp_test_secret",
  GEMINI_API_KEY: "test-gemini-key",
  GEMINI_MODEL: "gemini-test-model",
  CLIENT_URL: "http://helloworld.test",
})

// The app logs a lot with console.*; keep test output readable unless asked for.
if (!process.env.TEST_VERBOSE) {
  for (const method of ["log", "info", "warn", "error", "debug"]) {
    console[method] = () => {}
  }
}

// No test may touch the network. Tests that need fetch (AI video download) stub it.
globalThis.fetch = async (url) => {
  throw new Error(`Network access is disabled in tests (fetch ${url})`)
}
