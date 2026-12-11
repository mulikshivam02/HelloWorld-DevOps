// Entry point: load env, connect to the database and start listening.
// The Express app itself is built in app.js.
const dotenv = require("dotenv")
// Loading environment variables from .env file
dotenv.config()

const mongoose = require("mongoose")
const { createApp } = require("./app")
const database = require("./lib/database")
const { cloudinaryConnect } = require("./lib/cloudinary")
const events = require("./lib/events")
const logger = require("./lib/logger")

// Setting up port number
const PORT = process.env.PORT || 4000

// Connecting to database
database.connect()

// Connecting to cloudinary
cloudinaryConnect()

const app = createApp()

// Listening to the server
const server = app.listen(PORT, () => {
	logger.info({ port: Number(PORT) }, "App is listening")
})

// Graceful shutdown (k8s sends SIGTERM): stop accepting requests, let in-flight
// requests and event listeners finish, then close the database connection.
let shuttingDown = false
function shutdown(signal) {
	if (shuttingDown) return
	shuttingDown = true
	logger.info({ signal }, "Shutting down")
	setTimeout(() => {
		logger.error("Shutdown timed out")
		process.exit(1)
	}, 10000).unref()
	server.close(async () => {
		await events.flush()
		await mongoose.disconnect()
		process.exit(0)
	})
}
process.on("SIGTERM", () => shutdown("SIGTERM"))
process.on("SIGINT", () => shutdown("SIGINT"))
