// Identity's public interface for other modules. Other modules must not import
// identity's models; they call these functions (later: GET /internal/users/:id, plan §5).
const User = require("./models/User")

// { id, email, firstName, lastName, accountType, image, about } or null.
// Contains the email address: for server-side use only, never for public responses.
exports.getUserContact = async (userId) => {
  const user = await User.findById(userId)
    .select("email firstName lastName accountType image additionalDetails")
    .populate({ path: "additionalDetails", select: "about" })
  if (!user) return null
  return {
    id: String(user._id),
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    accountType: user.accountType,
    image: user.image,
    about: user.additionalDetails?.about ?? null,
  }
}
