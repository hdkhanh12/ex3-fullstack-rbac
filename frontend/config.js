const productionApi = 'https://it4409-ex3-rbac-api.vercel.app/api/v1';
const isLoopback = ['localhost', '127.0.0.1'].includes(location.hostname);
window.RBAC_API_BASE = isLoopback ? `http://${location.hostname}:3001/api/v1` : productionApi;
