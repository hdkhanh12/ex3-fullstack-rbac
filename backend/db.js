const mongoose = require('mongoose');

mongoose.set('transactionAsyncLocalStorage', true);
let connectionAttempt;

async function connectDatabase() {
  if (!process.env.MONGODB_URI) throw new Error('Thiếu cấu hình MONGODB_URI.');
  if (!connectionAttempt) {
    connectionAttempt = mongoose.connect(process.env.MONGODB_URI, {
      dbName: process.env.MONGODB_DB_NAME || 'it4409_rbac',
      serverSelectionTimeoutMS: 7000,
      maxPoolSize: 10
    });
  }
  try {
    return await connectionAttempt;
  } catch (error) {
    connectionAttempt = undefined;
    throw error;
  }
}

module.exports = { connectDatabase };
