// Builds the Express app without connecting to the database or listening,
// so tests can drive it with supertest. index.js does the bootstrapping.
const os = require("os")
const express = require("express")
const mongoose = require("mongoose")
const cookieParser = require("cookie-parser")
const cors = require("cors")
const fileUpload = require("express-fileupload")

// Routers per module (server/modules/*). Several modules share a public prefix,
// mirroring how the gateway will split these paths between services (plan §3).
const identityAuthRoutes = require("./modules/identity/routes/auth")
const identityProfileRoutes = require("./modules/identity/routes/profile")
const courseRoutes = require("./modules/course/routes/course")
const courseProfileRoutes = require("./modules/course/routes/profile")
const reviewRoutes = require("./modules/review/routes/review")
const enrollmentRoutes = require("./modules/enrollment/routes/enrollment")
const paymentRoutes = require("./modules/payment/routes/payment")
const paymentProfileRoutes = require("./modules/payment/routes/profile")
const contactRoutes = require("./modules/notification/routes/contact")
const certificateRoutes = require("./modules/certificate/routes/certificate")
const aiRoutes = require("./modules/ai/routes/ai")

// Event listeners (lib/events): modules react to each other's events instead of
// calling into each other's data. Requiring a listeners file registers it once.
require("./modules/notification/listeners")
require("./modules/enrollment/listeners")
require("./modules/course/listeners")

const { clientOrigins } = require("./lib/clientUrl")
const { requestId } = require("./lib/requestContext")
const httpLogger = require("./lib/httpLogger")
const logger = require("./lib/logger")

function createApp() {
	const app = express()

	// Request id (x-request-id, echoed back) and one JSON access-log line per request
	app.use(requestId)
	app.use(httpLogger)

	// Probes (k8s): liveness only says the process serves HTTP; readiness also needs
	// the database connection.
	app.get("/healthz", (req, res) => res.json({ status: "ok" }))
	app.get("/readyz", (req, res) => {
		const ready = mongoose.connection.readyState === 1
		return res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "not ready" })
	})

	// Middlewares
	app.use(express.json())
	app.use(cookieParser())
	// Only the configured frontend origin(s) may call the API with credentials.
	// (origin "*" together with credentials let any site make credentialed requests.)
	app.use(
		cors({
			// CLIENT_URL: the frontend origin, or a comma-separated list of origins
			origin: clientOrigins(),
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
	app.use("/api/v1/auth", identityAuthRoutes)
	app.use("/api/v1/profile", identityProfileRoutes)
	app.use("/api/v1/profile", courseProfileRoutes)
	app.use("/api/v1/profile", paymentProfileRoutes)
	app.use("/api/v1/course", courseRoutes)
	app.use("/api/v1/course", reviewRoutes)
	app.use("/api/v1/enrollment", enrollmentRoutes)
	app.use("/api/v1/payment", paymentRoutes)
	app.use("/api/v1/reach", contactRoutes)
	app.use("/api/v1/ai", aiRoutes)
	app.use("/api/v1/certificate", certificateRoutes)

	// Testing the server
	app.get("/", (req, res) => {
		return res.json({
			success: true,
			message: "Your server is up and running ...",
		})
	})

	// Last-resort error handler: an error thrown in a route (see lib/asyncHandler) or
	// by a body parser becomes a JSON response instead of crashing the process.
	// (Express recognises error handlers by their four parameters.)
	app.use((err, req, res, next) => {
		const status = err.status || err.statusCode || 500
		if (status >= 500) {
			logger.error({ err }, "Unhandled error")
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
