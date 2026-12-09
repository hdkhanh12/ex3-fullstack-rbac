const mongoose = require('mongoose');
const User = require('../models/User');
const Role = require('../models/Role');
const Permission = require('../models/Permission');
const { readIdentity, assertPermission, requirePermission } = require('../middleware/auth');
const { ApiError } = require('./http');
const { isId } = require('./validation');

const WriteLock = mongoose.model('RbacWriteState', new mongoose.Schema({ _id: String, revision: Number }));

function guardedWrite(permission, handler) {
  return [requirePermission(permission), async (req, res) => {
    const result = await mongoose.connection.transaction(async () => {
      // Tạo xung đột ghi giữa các thay đổi RBAC để MongoDB retry trên snapshot mới.
      await WriteLock.updateOne({ _id: 'rbac' }, { $inc: { revision: 1 } }, { upsert: true });
      const actor = await readIdentity(req.user._id);
      assertPermission(actor.permissions, permission);
      return handler(req, actor);
    });
    if (result.location) res.location(result.location);
    if (result.status === 204) return res.status(204).end();
    return res.status(result.status ?? 200).json(result.data);
  }];
}

async function targetUser(id) {
  const user = isId(id) ? await User.findOne({ _id: id, status: { $ne: 'deleted' } }) : null;
  if (!user) throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng.');
  return user;
}

async function targetRole(id) {
  const role = isId(id) ? await Role.findById(id) : null;
  if (!role) throw new ApiError(404, 'ROLE_NOT_FOUND', 'Không tìm thấy vai trò.');
  return role;
}

function ensureCanGrant(permissions, required) {
  if (required.some((code) => !permissions.has(code))) {
    throw new ApiError(403, 'PRIVILEGE_ESCALATION', 'Bạn chỉ được thay đổi các quyền mà mình đang có.');
  }
}

function ensureNotSelf(actorId, id) {
  if (String(actorId) === String(id)) throw new ApiError(403, 'SELF_ACTION_FORBIDDEN', 'Bạn không thể thực hiện thao tác này trên chính mình.');
}

async function ensureAnotherAdmin(user) {
  if (user.status !== 'active') return;
  const role = await Role.findOne({ code: 'super-admin' }).select('_id');
  if (!role || !user.roles.some((id) => id.equals(role._id))) return;
  const other = await User.exists({ _id: { $ne: user._id }, roles: role._id, status: 'active' });
  if (!other) throw new ApiError(409, 'LAST_SUPER_ADMIN', 'Phải còn ít nhất một quản trị viên tối cao đang hoạt động.');
}

function ensureEditablePermissions(role) {
  if (role.isSystem) throw new ApiError(409, 'SYSTEM_ROLE_PROTECTED', 'Không thể xóa hoặc đổi bộ quyền của vai trò hệ thống.');
}

async function verifyPermissionCodes(codes) {
  const unique = [...new Set(codes)];
  const count = await Permission.countDocuments({ code: { $in: unique } });
  if (count !== unique.length) throw new ApiError(400, 'PERMISSION_NOT_FOUND', 'Có mã quyền không tồn tại.');
  return unique;
}

module.exports = { guardedWrite, targetUser, targetRole, ensureCanGrant, ensureNotSelf, ensureAnotherAdmin, ensureEditablePermissions, verifyPermissionCodes, WriteLock };
