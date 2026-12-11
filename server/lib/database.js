const mongoose = require("mongoose");
const logger = require("./logger");

const MONGODB_URL = process.env.MONGODB_URL;

// /readyz reports not-ready while the connection is down; these lines say why.
mongoose.connection.on("disconnected", () => logger.warn("MongoDB disconnected"));
mongoose.connection.on("reconnected", () => logger.info("MongoDB reconnected"));

exports.connect = () => {
	mongoose
		.connect(MONGODB_URL, {
			useNewUrlparser: true,
			useUnifiedTopology: true,
		})
		.then(() => logger.info("DB Connection Success"))
		.catch((err) => {
			// The URL may contain credentials, so only the error is logged.
			logger.fatal({ err }, "DB Connection Failed");
			process.exit(1);
		});
};
