require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { connectDatabase } = require('./db');
const { authenticate } = require('./middleware/auth');
const { ApiError, errorHandler } = require('./utils/http');
const auth = require('./routes/auth');
const users = require('./routes/users');
const roles = require('./routes/roles');
const permissions = require('./routes/permissions');

const app = express();
const origins = (process.env.CORS_ORIGINS ?? '').split(',').map((entry) => entry.trim()).filter(Boolean);

app.disable('x-powered-by');
app.use(cors({ origin: origins, methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization'], exposedHeaders: ['Location'] }));
app.use(express.json({ limit: '32kb' }));

app.get('/health', async (req, res) => {
  const db = await connectDatabase();
  await db.connection.db.command({ ping: 1 });
  res.json({ status: 'ok' });
});

const api = express.Router();
api.use(async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!process.env.JWT_SECRET) throw new Error('Thiếu cấu hình JWT_SECRET.');
  await connectDatabase();
  next();
});
api.use(auth);
api.use('/users', authenticate, users);
api.use('/roles', authenticate, roles);
api.use('/permissions', authenticate, permissions);
app.use('/api/v1', api);
app.use((req, res, next) => next(new ApiError(404, 'ENDPOINT_NOT_FOUND', 'Đường dẫn API không tồn tại.')));
app.use(errorHandler);

module.exports = app;
