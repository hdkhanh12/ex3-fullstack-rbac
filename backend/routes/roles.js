const express = require('express');
const Role = require('../models/Role');
const User = require('../models/User');
const Permission = require('../models/Permission');
const { requirePermission } = require('../middleware/auth');
const { ApiError, pageResult, permissionFields, roleView } = require('../utils/http');
const { guardedWrite, targetRole, ensureCanGrant, ensureEditablePermissions, verifyPermissionCodes } = require('../utils/rbac');
const validation = require('../utils/validation');

const router = express.Router();
const textFields = { name: validation.name, description: validation.description };
const countUsers = (role) => User.countDocuments({ roles: role._id, status: { $ne: 'deleted' } });

router.get('/', requirePermission('roles:read'), async (req, res) => {
  const options = validation.listQuery(req.query, { sortFields: ['name', 'code', 'createdAt'], defaultSort: 'name' });
  const filter = {};
  if (options.q) {
    const regex = { $regex: options.q, $options: 'i' };
    filter.$or = [{ code: regex }, { name: regex }];
  }
  const [roles, total] = await Promise.all([
    Role.find(filter).sort(`${options.sort} _id`).skip((options.page - 1) * options.limit).limit(options.limit).lean(),
    Role.countDocuments(filter)
  ]);
  const ids = roles.map((role) => role._id);
  const counts = await User.aggregate([
    { $match: { roles: { $in: ids }, status: { $ne: 'deleted' } } },
    { $project: { roles: { $setIntersection: ['$roles', ids] } } },
    { $unwind: '$roles' },
    { $group: { _id: '$roles', count: { $sum: 1 } } }
  ]);
  const byRole = new Map(counts.map(({ _id, count }) => [String(_id), count]));
  res.json(pageResult(roles.map((role) => roleView(role, byRole.get(String(role._id)) ?? 0)), options, total));
});

router.post('/', ...guardedWrite('roles:create', async (req, actor) => {
  const input = validation.bodyFields(req.body, {
    ...textFields, code: validation.roleCode, permissions: validation.permissions
  }, ['code', 'name', 'permissions']);
  if (await Role.exists({ code: input.code })) throw new ApiError(409, 'ROLE_CODE_EXISTS', 'Mã vai trò đã tồn tại.');
  input.permissions = await verifyPermissionCodes(input.permissions);
  ensureCanGrant(actor.permissions, input.permissions);
  const role = await Role.create(input);
  return { status: 201, location: `/api/v1/roles/${role.id}`, data: roleView(role, 0) };
}));

router.get('/:roleId', requirePermission('roles:read'), async (req, res) => {
  const role = await targetRole(req.params.roleId);
  res.json(roleView(role, await countUsers(role)));
});

router.patch('/:roleId', ...guardedWrite('roles:update', async (req) => {
  const patch = validation.bodyFields(req.body, textFields);
  const role = await targetRole(req.params.roleId);
  role.set(patch);
  await role.save();
  return { data: roleView(role, await countUsers(role)) };
}));

router.delete('/:roleId', ...guardedWrite('roles:delete', async (req) => {
  const role = await targetRole(req.params.roleId);
  ensureEditablePermissions(role);
  if (await countUsers(role)) throw new ApiError(409, 'ROLE_IN_USE', 'Vai trò đang được gán cho người dùng.');
  await Role.deleteOne({ _id: role._id });
  return { status: 204 };
}));

router.get('/:roleId/permissions', requirePermission('roles:read'), async (req, res) => {
  const role = await targetRole(req.params.roleId);
  const data = await Permission.find({ code: { $in: role.permissions } }).sort('resource code').select(permissionFields).lean();
  res.json({ data, meta: { totalItems: data.length } });
});

router.put('/:roleId/permissions', ...guardedWrite('roles:update', async (req, actor) => {
  const { permissions } = validation.bodyFields(req.body, { permissions: validation.permissions }, ['permissions']);
  const role = await targetRole(req.params.roleId);
  ensureEditablePermissions(role);
  const proposed = await verifyPermissionCodes(permissions);
  const changed = proposed.filter((code) => !role.permissions.includes(code))
    .concat(role.permissions.filter((code) => !proposed.includes(code)));
  ensureCanGrant(actor.permissions, changed);
  role.permissions = proposed;
  await role.save();
  return { data: roleView(role, await countUsers(role)) };
}));

module.exports = router;
