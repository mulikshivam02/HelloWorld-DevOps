// Builds the Express app without connecting to the database or listening,
// so tests can drive it with supertest. index.js does the bootstrapping.
const os = require("os")
const express = require("express")
const cookieParser = require("cookie-parser")
const cors = require("cors")
const fileUpload = require("express-fileupload")

const userRoutes = require("./routes/user")
const profileRoutes = require("./routes/profile")
const courseRoutes = require("./routes/Course")
const paymentRoutes = require("./routes/Payments")
const contactUsRoute = require("./routes/Contact")
const certificateRoutes = require("./routes/Certificate")
const aiRoutes = require("./routes/AI")

// CLIENT_URL is the frontend origin, or a comma-separated list of origins.
function allowedOrigins() {
	return (process.env.CLIENT_URL || "")
		.split(",")
		.map((origin) => origin.trim().replace(/\/+$/, ""))
		.filter(Boolean)
}

function createApp() {
	const app = express()

	// Middlewares
	app.use(express.json())
	app.use(cookieParser())
	// Only the configured frontend origin(s) may call the API with credentials.
	// (origin "*" together with credentials let any site make credentialed requests.)
	app.use(
		cors({
			origin: allowedOrigins(),
			credentials: true,
		})
	)
	app.use(
		fileUpload({
			useTempFiles: true,
			tempFileDir: os.tmpdir(),
		})
	)

	// Setting up routes
	app.use("/api/v1/auth", userRoutes)
	app.use("/api/v1/profile", profileRoutes)
	app.use("/api/v1/course", courseRoutes)
	app.use("/api/v1/payment", paymentRoutes)
	app.use("/api/v1/reach", contactUsRoute)
	app.use("/api/v1/ai", aiRoutes)
	app.use("/api/v1/certificate", certificateRoutes)

	// Testing the server
	app.get("/", (req, res) => {
		return res.json({
			success: true,
			message: "Your server is up and running ...",
		})
	})

	// Last-resort error handler: an error thrown in a route (see utils/asyncHandler) or
	// by a body parser becomes a JSON response instead of crashing the process.
	// eslint-disable-next-line no-unused-vars
	app.use((err, req, res, next) => {
		const status = err.status || err.statusCode || 500
		if (status >= 500) {
			console.error("Unhandled error:", err)
		}
		if (res.headersSent) {
			// Too late for a JSON reply; let Express close the connection.
			return next(err)
		}
		return res.status(status).json({
			success: false,
			message: status < 500 && err.expose ? err.message : "Internal server error",
		})
	})

	return app
}

module.exports = { createApp }
