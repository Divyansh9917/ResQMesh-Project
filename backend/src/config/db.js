const { MongoClient } = require("mongodb");
const env = require("./env");

let client = null;
let db = null;

async function connectDB() {
  if (db) return db;
  client = new MongoClient(env.mongoUri, {
    serverSelectionTimeoutMS: 5000,
  });
  await client.connect();
  db = client.db(env.mongoDbName);
  return db;
}

function getDB() {
  if (!db) {
    throw new Error("Database not connected. Call connectDB() first.");
  }
  return db;
}

function getClient() {
  if (!client) {
    throw new Error("Database client not connected. Call connectDB() first.");
  }
  return client;
}

async function pingDB() {
  if (!db) {
    await connectDB();
  }
  const result = await db.command({ ping: 1 });
  return result.ok === 1;
}

async function closeDB() {
  if (client) {
    await client.close();
    client = null;
    db = null;
  }
}

module.exports = {
  connectDB,
  getDB,
  getClient,
  pingDB,
  closeDB,
};
