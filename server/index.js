// Entry point: load env, connect to the database and start listening.
// The Express app itself is built in app.js.
const dotenv = require("dotenv")
// Loading environment variables from .env file
dotenv.config()

const { createApp } = require("./app")
const database = require("./config/database")
const { cloudinaryConnect } = require("./config/cloudinary")

// Setting up port number
const PORT = process.env.PORT || 4000

// Connecting to database
database.connect()

// Connecting to cloudinary
cloudinaryConnect()

const app = createApp()

// Listening to the server
app.listen(PORT, () => {
	console.log(`App is listening at ${PORT}`)
})
