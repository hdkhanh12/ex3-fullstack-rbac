const express = require('express');
const bcrypt = require('bcryptjs');
const Role = require('../models/Role');
const User = require('../models/User');
const { assertPermission, requirePermission } = require('../middleware/auth');
const { ApiError, pageResult, roleFields, roleSummary, userView } = require('../utils/http');
const { guardedWrite, targetUser, targetRole, ensureCanGrant, ensureNotSelf, ensureAnotherAdmin } = require('../utils/rbac');
const validation = require('../utils/validation');

const router = express.Router();
const profileFields = { email: validation.email, fullName: validation.name, phone: validation.phone };

router.get('/', requirePermission('users:read'), async (req, res) => {
  const options = validation.listQuery(req.query, {
    sortFields: ['fullName', 'email', 'createdAt', 'lastLoginAt'], defaultSort: '-createdAt',
    filters: { status: (value) => ['active', 'locked'].includes(value), roleId: validation.isId }
  });
  const filter = { status: options.status ?? { $ne: 'deleted' } };
  if (options.roleId) filter.roles = options.roleId;
  if (options.q) {
    const search = { $regex: options.q, $options: 'i' };
    filter.$or = [{ fullName: search }, { email: search }];
  }
  const [users, total] = await Promise.all([
    User.find(filter).sort(`${options.sort} _id`).skip((options.page - 1) * options.limit).limit(options.limit).populate('roles', roleFields).lean(),
    User.countDocuments(filter)
  ]);
  res.json(pageResult(users.map(userView), options, total));
});

router.post('/', ...guardedWrite('users:create', async (req, actor) => {
  const { password, roleIds, ...profile } = validation.bodyFields(req.body, {
    ...profileFields, password: validation.password, roleIds: validation.roleIds
  }, ['email', 'fullName', 'password']);
  if (await User.exists({ email: profile.email })) throw new ApiError(409, 'EMAIL_ALREADY_EXISTS', 'Email đã tồn tại.');

  if (roleIds !== undefined) assertPermission(actor.permissions, 'roles:assign');
  let roles;
  if (roleIds?.length) {
    const unique = [...new Set(roleIds.map((id) => id.toLowerCase()))];
    roles = await Role.find({ _id: { $in: unique } });
    if (roles.length !== unique.length) throw new ApiError(400, 'ROLE_NOT_FOUND', 'Có vai trò không tồn tại.');
    ensureCanGrant(actor.permissions, roles.flatMap((role) => role.permissions));
  } else {
    const member = await Role.findOne({ code: 'member' });
    if (!member) throw new Error('Missing seeded member role');
    roles = [member];
  }
  const user = await User.create({ ...profile, roles: roles.map((role) => role._id), passwordHash: await bcrypt.hash(password, 12) });
  await user.populate('roles', roleFields);
  return { status: 201, location: `/api/v1/users/${user.id}`, data: userView(user) };
}));

router.get('/:userId', requirePermission('users:read'), async (req, res) => {
  const user = await targetUser(req.params.userId);
  await user.populate('roles', roleFields);
  res.json(userView(user));
});

router.patch('/:userId', ...guardedWrite('users:update', async (req, actor) => {
  const patch = validation.bodyFields(req.body, { ...profileFields, status: validation.status });
  const user = await targetUser(req.params.userId);
  if (patch.status === 'locked') {
    ensureNotSelf(actor.user._id, user._id);
    await ensureAnotherAdmin(user);
  }
  user.set(patch);
  await user.save();
  await user.populate('roles', roleFields);
  return { data: userView(user) };
}));

router.delete('/:userId', ...guardedWrite('users:delete', async (req, actor) => {
  const user = await targetUser(req.params.userId);
  ensureNotSelf(actor.user._id, user._id);
  await ensureAnotherAdmin(user);
  user.status = 'deleted';
  await user.save();
  return { status: 204 };
}));

router.get('/:userId/roles', requirePermission('users:read'), async (req, res) => {
  const user = await targetUser(req.params.userId);
  await user.populate('roles', roleFields);
  res.json({ data: user.roles.map(roleSummary), meta: { totalItems: user.roles.length } });
});

router.put('/:userId/roles/:roleId', ...guardedWrite('roles:assign', async (req, actor) => {
  const user = await targetUser(req.params.userId);
  const role = await targetRole(req.params.roleId);
  ensureCanGrant(actor.permissions, role.permissions);
  await User.updateOne({ _id: user._id, roles: { $ne: role._id } }, { $addToSet: { roles: role._id } });
  return { status: 204 };
}));

router.delete('/:userId/roles/:roleId', ...guardedWrite('roles:assign', async (req, actor) => {
  const user = await targetUser(req.params.userId);
  const role = await targetRole(req.params.roleId);
  ensureNotSelf(actor.user._id, user._id);
  ensureCanGrant(actor.permissions, role.permissions);
  if (role.code === 'super-admin') await ensureAnotherAdmin(user);
  await User.updateOne({ _id: user._id, roles: role._id }, { $pull: { roles: role._id } });
  return { status: 204 };
}));

module.exports = router;
