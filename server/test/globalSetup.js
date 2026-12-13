// Starts one in-memory MongoDB replica set for the whole test run.
// The binary version is pinned in package.json ("config.mongodbMemoryServer.version")
// to match production (mongo:6). Each Jest worker uses its own database on it.
const { MongoMemoryReplSet } = require("mongodb-memory-server")

module.exports = async () => {
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
  })
  globalThis.__MONGO_REPLSET__ = replSet
  process.env.MONGO_TEST_URI = replSet.getUri()
}
