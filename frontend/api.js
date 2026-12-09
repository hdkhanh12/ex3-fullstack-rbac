const tokenKey = 'rbac_token';
const api = axios.create({ baseURL: window.RBAC_API_BASE || undefined, timeout: 15000 });

function onAuthError(status) {
  window.dispatchEvent(new CustomEvent('rbac:auth', { detail: status }));
}

api.interceptors.request.use((config) => {
  if (!window.RBAC_API_BASE) throw new Error('Chưa cấu hình URL Backend cho bản triển khai.');
  const token = sessionStorage.getItem(tokenKey);
  if (token && config.url !== '/auth/tokens') config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use((response) => response, (error) => {
  if (error.config?.url !== '/auth/tokens') {
    if (error.response?.status === 401) {
      sessionStorage.removeItem(tokenKey);
      onAuthError(401);
    } else if (error.response?.status === 403 && error.config?.url !== '/me') {
      onAuthError(403);
    }
  }
  throw error;
});

function errorMessage(error) {
  if (!window.RBAC_API_BASE) return 'Chưa cấu hình URL Backend cho bản triển khai.';
  if (!error.response) return 'Không kết nối được máy chủ. Vui lòng thử lại.';
  return error.response.data?.error?.message || 'Không thực hiện được yêu cầu.';
}

function fieldsFrom(error) {
  const data = error.response?.data?.error;
  if (data?.code === 'EMAIL_ALREADY_EXISTS') return { email: data.message };
  if (data?.code === 'ROLE_CODE_EXISTS') return { code: data.message };
  return Object.fromEntries((data?.details ?? []).map(({ field, message }) => [field, message]));
}

async function allRoles() {
  const roles = [];
  let page = 1;
  let totalPages;
  do {
    const { data } = await api.get('/roles', { params: { page, limit: 100 } });
    roles.push(...data.data);
    totalPages = data.meta.totalPages;
    page += 1;
  } while (page <= totalPages);
  return roles;
}
