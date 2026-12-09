const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { authenticate } = require('../middleware/auth');
const { ApiError, userView } = require('../utils/http');
const { bodyFields, email } = require('../utils/validation');

const router = express.Router();
const fields = {
  grantType: [null, (value) => value === 'password', 'grantType phải là password.'],
  email,
  password: [null, (value) => typeof value === 'string' && value.length > 0 && Buffer.byteLength(value) <= 72, 'Mật khẩu không hợp lệ.']
};

router.post('/auth/tokens', async (req, res) => {
  const input = bodyFields(req.body, fields, Object.keys(fields));
  const user = await User.findOne({ email: input.email, status: { $ne: 'deleted' } }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không đúng.');
  }
  if (user.status === 'locked') throw new ApiError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khóa.');
  const login = await User.updateOne({ _id: user._id, status: 'active' }, { $set: { lastLoginAt: new Date() } });
  if (!login.matchedCount) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không đúng.');

  const expiresIn = Number(process.env.ACCESS_TOKEN_TTL || 3600);
  const accessToken = jwt.sign({ sub: String(user._id) }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn });
  res.set('Cache-Control', 'no-store').json({ tokenType: 'Bearer', accessToken, expiresIn });
});

router.get('/me', authenticate, (req, res) => {
  res.json({ ...userView(req.user), permissions: [...req.permissions].sort() });
});

module.exports = router;
