class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const detail = (field, issue, message) => ({ field, issue, message });
const permissionFields = 'code resource action description -_id';
const roleFields = 'code name';

function userView(user) {
  return {
    id: String(user._id), email: user.email, fullName: user.fullName, phone: user.phone ?? null,
    status: user.status, roles: user.roles.map(roleSummary), lastLoginAt: user.lastLoginAt ?? null,
    createdAt: user.createdAt, updatedAt: user.updatedAt
  };
}

function roleSummary(role) {
  return { id: String(role._id), code: role.code, name: role.name };
}

function roleView(role, userCount) {
  return {
    ...roleSummary(role), description: role.description ?? null, isSystem: role.isSystem,
    permissions: role.permissions, userCount, createdAt: role.createdAt, updatedAt: role.updatedAt
  };
}

function pageResult(data, { page, limit }, totalItems) {
  return { data, meta: { page, limit, totalItems, totalPages: Math.ceil(totalItems / limit) } };
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error.type === 'entity.parse.failed') {
    error = new ApiError(400, 'MALFORMED_JSON', 'Nội dung gửi lên không phải JSON hợp lệ.');
  } else if (error.type === 'entity.too.large') {
    error = new ApiError(400, 'VALIDATION_ERROR', 'Nội dung gửi lên quá lớn.');
  } else if (error.code === 11000 && error.keyPattern?.email) {
    error = new ApiError(409, 'EMAIL_ALREADY_EXISTS', 'Email đã tồn tại.');
  } else if (error.code === 11000 && error.keyPattern?.code) {
    error = new ApiError(409, 'ROLE_CODE_EXISTS', 'Mã vai trò đã tồn tại.');
  }
  if (!(error instanceof ApiError)) {
    console.error('Request failed', { method: req.method, error: error.name, code: error.code });
    error = new ApiError(500, 'INTERNAL_ERROR', 'Máy chủ gặp lỗi. Vui lòng thử lại.');
  }
  const { status, code, message, details } = error;
  res.status(status).json({ error: { code, message, ...(details && { details }) } });
}

module.exports = { ApiError, detail, errorHandler, pageResult, permissionFields, roleFields, roleSummary, roleView, userView };
