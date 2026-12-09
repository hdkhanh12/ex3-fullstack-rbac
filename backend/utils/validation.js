const { ApiError, detail } = require('./http');

const isId = (value) => typeof value === 'string' && /^[0-9a-f]{24}$/i.test(value);
const isEmail = (value) => typeof value === 'string' && /^\S+@\S+\.\S+$/.test(value);
const isName = (value) => typeof value === 'string' && value.length >= 2 && value.length <= 100;
const isPassword = (value) => typeof value === 'string' && Buffer.byteLength(value) <= 72 && /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(value);
const escapeSearch = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const email = [(value) => typeof value === 'string' ? value.trim().toLowerCase() : value, isEmail, 'Email không đúng định dạng.'];
const phone = [(value) => typeof value === 'string' ? value.trim() || null : value, (value) => value === null || (typeof value === 'string' && /^\+[1-9]\d{7,14}$/.test(value)), 'Số điện thoại phải theo định dạng E.164.'];
const name = [(value) => typeof value === 'string' ? value.trim() : value, isName, 'Tên phải có từ 2 đến 100 ký tự.'];
const description = [(value) => typeof value === 'string' ? value.trim() || null : value, (value) => value === null || typeof value === 'string', 'Mô tả phải là văn bản.'];
const roleIds = [null, (list) => Array.isArray(list) && list.every(isId), 'Danh sách vai trò phải chứa ID hợp lệ.'];
const permissions = [null, (list) => Array.isArray(list) && list.every((code) => typeof code === 'string' && code.length > 0), 'Quyền phải là một mảng mã quyền.'];
const password = [null, isPassword, 'Mật khẩu phải có ít nhất 8 ký tự, gồm chữ hoa, số, ký tự đặc biệt và tối đa 72 byte.', 'WEAK_PASSWORD'];
const roleCode = [null, (value) => typeof value === 'string' && /^[a-z][a-z0-9-]{2,49}$/.test(value), 'Mã vai trò cần 3–50 ký tự, bắt đầu bằng chữ thường.'];
const status = [null, (value) => ['active', 'locked'].includes(value), 'Trạng thái phải là active hoặc locked.'];

function bodyFields(body, fields, required = []) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Nội dung phải là một đối tượng JSON.');
  }
  const values = {};
  const errors = [];
  for (const field of required) {
    if (!Object.hasOwn(body, field)) errors.push(detail(field, 'REQUIRED', 'Trường bắt buộc.'));
  }
  for (const [field, value] of Object.entries(body)) {
    if (!Object.hasOwn(fields, field)) {
      errors.push(detail(field, 'FIELD_NOT_ALLOWED', 'Trường này không được phép.'));
      continue;
    }
    const [normalize, validate, message, issue = 'INVALID_VALUE'] = fields[field];
    const normalized = normalize ? normalize(value) : value;
    if (validate(normalized)) values[field] = normalized;
    else errors.push(detail(field, issue, message));
  }
  if (errors.length) throw new ApiError(400, 'VALIDATION_ERROR', 'Dữ liệu đầu vào không hợp lệ.', errors);
  return values;
}

function listQuery(query, { sortFields, defaultSort, filters = {} }) {
  const errors = [];
  const sort = query.sort ?? defaultSort;
  const validSort = typeof sort === 'string' && sortFields.includes(sort.replace(/^-/, ''));
  const result = { sort: validSort ? sort : defaultSort, q: '' };
  if (!validSort) errors.push(detail('sort', 'INVALID_VALUE', 'Trường sắp xếp không hợp lệ.'));
  for (const [field, fallback, max] of [['page', 1, Number.MAX_SAFE_INTEGER], ['limit', 10, 100]]) {
    const raw = query[field];
    const value = raw === undefined ? fallback : Number(raw);
    if ((raw !== undefined && (typeof raw !== 'string' || !/^\d+$/.test(raw))) || !Number.isSafeInteger(value) || value < 1 || value > max) {
      errors.push(detail(field, 'INVALID_VALUE', 'Giá trị phân trang ngoài phạm vi.'));
    }
    result[field] = value;
  }
  if (query.q !== undefined) {
    if (typeof query.q !== 'string' || query.q.trim().length < 2 || query.q.trim().length > 100) {
      errors.push(detail('q', 'INVALID_VALUE', 'Từ khóa phải có từ 2 đến 100 ký tự.'));
    } else result.q = escapeSearch(query.q.trim());
  }
  for (const [key, value] of Object.entries(query)) {
    if (Object.hasOwn(filters, key)) {
      if (filters[key](value)) result[key] = value;
      else errors.push(detail(key, 'INVALID_VALUE', 'Bộ lọc không hợp lệ.'));
    } else if (!['q', 'sort', 'page', 'limit'].includes(key)) {
      errors.push(detail(key, 'INVALID_VALUE', 'Tham số không được hỗ trợ.'));
    }
  }
  if (errors.length) throw new ApiError(400, 'INVALID_QUERY_PARAMETER', 'Tham số truy vấn không hợp lệ.', errors);
  return result;
}

module.exports = { bodyFields, description, email, isEmail, isId, isPassword, listQuery, name, password, permissions, phone, roleCode, roleIds, status };
