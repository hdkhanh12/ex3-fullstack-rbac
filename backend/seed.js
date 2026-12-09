require('dotenv').config();
const { randomBytes } = require('node:crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { connectDatabase } = require('./db');
const Permission = require('./models/Permission');
const Role = require('./models/Role');
const User = require('./models/User');
const { WriteLock } = require('./utils/rbac');
const { isEmail, isPassword } = require('./utils/validation');

const catalog = {
  'users:read': 'Xem danh sách và chi tiết người dùng',
  'users:create': 'Tạo người dùng',
  'users:update': 'Sửa thông tin, khóa hoặc mở khóa',
  'users:delete': 'Xóa mềm người dùng',
  'roles:read': 'Xem vai trò và quyền của vai trò',
  'roles:create': 'Tạo vai trò',
  'roles:update': 'Chỉnh sửa vai trò và bộ quyền',
  'roles:delete': 'Xóa vai trò',
  'roles:assign': 'Gán hoặc gỡ vai trò',
  'permissions:read': 'Xem danh mục quyền'
};

const defaults = [
  { code: 'super-admin', name: 'Quản trị viên tối cao', permissions: Object.keys(catalog) },
  { code: 'user-manager', name: 'Quản lý người dùng', permissions: ['users:read', 'users:create', 'users:update', 'roles:read', 'roles:assign', 'permissions:read'] },
  { code: 'auditor', name: 'Kiểm toán viên', permissions: ['users:read', 'roles:read', 'permissions:read'] },
  { code: 'member', name: 'Thành viên', permissions: [] }
];

const reviewers = [
  ['gv.admin@example.test', 'Quản trị viên kiểm tra', 'super-admin', 'SEED_ADMIN_PASSWORD'],
  ['gv.manager@example.test', 'Quản lý kiểm tra', 'user-manager', 'SEED_MANAGER_PASSWORD'],
  ['gv.auditor@example.test', 'Kiểm toán viên kiểm tra', 'auditor', 'SEED_AUDITOR_PASSWORD'],
  ['gv.member@example.test', 'Thành viên kiểm tra', 'member', 'SEED_MEMBER_PASSWORD']
];

async function seed() {
  const accounts = reviewers.map(([email, fullName, role, setting]) => {
    const password = process.env[setting];
    if (!isPassword(password)) throw new Error(`Cần mật khẩu hợp lệ cho ${setting}.`);
    return { email, fullName, role, password };
  });
  const extra = ['Nguyen Anh', 'Nguyen Bình', 'Nguyen Châu', 'Trần Dương', 'Lê Hà', 'Phạm Linh'];
  extra.forEach((fullName, index) => accounts.push({
    email: `demo.${index + 1}@example.test`, fullName,
    role: index === 0 ? 'tro-giang' : 'member', status: index === 5 ? 'locked' : 'active',
    password: `Demo@1${randomBytes(16).toString('hex')}`
  }));

  if (process.env.SEED_STUDENT_EMAIL || process.env.SEED_STUDENT_NAME || process.env.SEED_STUDENT_PASSWORD) {
    const email = process.env.SEED_STUDENT_EMAIL?.trim().toLowerCase();
    const fullName = process.env.SEED_STUDENT_NAME?.trim();
    const password = process.env.SEED_STUDENT_PASSWORD;
    if (!isEmail(email) || !fullName || !isPassword(password)) throw new Error('Cấu hình tài khoản sinh viên chưa hợp lệ.');
    if (accounts.some((account) => account.email === email)) throw new Error('Email sinh viên trùng tài khoản demo.');
    accounts.unshift({ email, fullName, password, role: 'super-admin' });
  }

  await connectDatabase();
  await Promise.all([Permission.init(), Role.init(), User.init(), WriteLock.init()]);
  for (const [code, description] of Object.entries(catalog)) {
    const [resource, action] = code.split(':');
    await Permission.updateOne({ code }, { $set: { resource, action, description } }, { upsert: true });
  }
  for (const role of defaults) {
    await Role.updateOne({ code: role.code }, { $setOnInsert: { ...role, isSystem: true } }, { upsert: true });
  }
  await Role.updateOne({ code: 'tro-giang' }, { $setOnInsert: {
    name: 'Trợ giảng', description: 'Hỗ trợ đọc danh sách và vai trò.', permissions: ['users:read', 'roles:read']
  } }, { upsert: true });
  await WriteLock.updateOne({ _id: 'rbac' }, { $setOnInsert: { revision: 0 } }, { upsert: true });
  const roleByCode = new Map((await Role.find()).map((role) => [role.code, role._id]));
  for (const { email, fullName, role, status = 'active', password } of accounts) {
    if (await User.exists({ email })) continue;
    await User.create({ email, fullName, roles: [roleByCode.get(role)], status, passwordHash: await bcrypt.hash(password, 12) });
  }
  console.log('Seed đã kiểm tra đủ các vai trò và tài khoản của Ex3.');
}

if (require.main === module) {
  (async () => {
    try {
      await seed();
    } catch (error) {
      console.error('Seed thất bại.', { error: error.name, code: error.code });
      process.exitCode = 1;
    } finally {
      await mongoose.disconnect();
    }
  })();
}

module.exports = { seed };
