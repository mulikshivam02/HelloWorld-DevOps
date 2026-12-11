// Authentication and role middleware.
// The JWT is signed at login with { email, id, accountType } (24h lifetime). Role checks
// read accountType from the verified token; they do not look the user up in the database.
const jwt = require("jsonwebtoken")

// Same precedence as before: cookie, then body, then "Authorization: Bearer <token>".
function extractToken(req) {
	const header = req.header("Authorization")
	return (
		req.cookies?.token ||
		req.body?.token ||
		(header ? header.replace("Bearer ", "") : undefined)
	)
}

// This function is used as middleware to authenticate user requests
exports.auth = (req, res, next) => {
	const token = extractToken(req)

	// If JWT is missing, return 401 Unauthorized response
	if (!token) {
		return res.status(401).json({ success: false, message: `Token Missing` })
	}

	try {
		// Verifying the JWT using the secret key stored in environment variables
		req.user = jwt.verify(token, process.env.JWT_SECRET)
	} catch (error) {
		// If JWT verification fails, return 401 Unauthorized response
		return res.status(401).json({ success: false, message: "token is invalid" })
	}

	// If JWT is valid, move on to the next middleware or request handler
	next()
}

const ROLE_LABELS = {
	Student: "Students",
	Instructor: "Instructor",
	Admin: "Admin",
}

// Returns middleware that only lets accounts of the given type through.
// Tokens issued before accountType was added to the payload must log in again.
function requireRole(accountType) {
	return (req, res, next) => {
		if (!req.user?.accountType) {
			return res.status(401).json({
				success: false,
				message: "Session expired, please log in again",
			})
		}
		if (req.user.accountType !== accountType) {
			return res.status(401).json({
				success: false,
				message: `This is a Protected Route for ${ROLE_LABELS[accountType]}`,
			})
		}
		next()
	}
}

exports.requireRole = requireRole
exports.isStudent = requireRole("Student")
exports.isInstructor = requireRole("Instructor")
exports.isAdmin = requireRole("Admin")
