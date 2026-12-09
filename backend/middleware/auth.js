const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { ApiError } = require('../utils/http');
const { isId } = require('../utils/validation');

async function readIdentity(id) {
  const user = await User.findOne({ _id: id, status: 'active' }).populate('roles').lean();
  if (!user) throw new ApiError(401, 'INVALID_TOKEN', 'Phiên đăng nhập không còn hợp lệ.');
  return { user, permissions: new Set(user.roles.flatMap((role) => role.permissions)) };
}

async function authenticate(req, res, next) {
  const authorization = req.get('Authorization');
  if (!authorization) throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập.');
  const match = /^Bearer ([^\s]+)$/i.exec(authorization);
  let id;
  try {
    if (!match) throw new Error('Invalid authorization format');
    id = jwt.verify(match[1], process.env.JWT_SECRET, { algorithms: ['HS256'] }).sub;
    if (!isId(id)) throw new Error('Invalid subject');
  } catch (error) {
    if (error.name === 'TokenExpiredError') throw new ApiError(401, 'TOKEN_EXPIRED', 'Phiên đăng nhập đã hết hạn.');
    throw new ApiError(401, 'INVALID_TOKEN', 'Token không hợp lệ.');
  }
  Object.assign(req, await readIdentity(id));
  next();
}

function assertPermission(permissions, permission) {
  if (!permissions.has(permission)) throw new ApiError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này.');
}

function requirePermission(permission) {
  return (req, res, next) => {
    assertPermission(req.permissions, permission);
    next();
  };
}

module.exports = { authenticate, readIdentity, assertPermission, requirePermission };
