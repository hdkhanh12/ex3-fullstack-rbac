const { useCallback, useEffect, useRef, useState } = React;

const emptyList = { data: [], meta: { page: 1, totalItems: 0, totalPages: 0 } };
const tabs = [
  { id: 'users', label: 'Người dùng', permission: 'users:read', symbol: '♙' },
  { id: 'roles', label: 'Vai trò', permission: 'roles:read', symbol: '◇' },
  { id: 'profile', label: 'Hồ sơ của tôi', symbol: '▤' }
];

function App() {
  const [me, setMe] = useState(null);
  const [tab, setTab] = useState(null);
  const [busy, setBusy] = useState(Boolean(sessionStorage.getItem(tokenKey)));
  const [loginMessage, setLoginMessage] = useState('');
  const [notice, setNotice] = useState(null);
  const noticeTimer = useRef();

  const notify = useCallback((message, kind = 'success') => {
    window.clearTimeout(noticeTimer.current);
    setNotice({ message, kind });
    noticeTimer.current = window.setTimeout(() => setNotice(null), 4000);
  }, []);

  const reloadMe = useCallback(async () => {
    const currentToken = sessionStorage.getItem(tokenKey);
    if (!currentToken) return;
    const { data } = await api.get('/me');
    if (sessionStorage.getItem(tokenKey) === currentToken) setMe(data);
  }, []);

  useEffect(() => {
    async function restore() {
      try {
        await reloadMe();
      } catch (error) {
        setLoginMessage(errorMessage(error));
      } finally {
        setBusy(false);
      }
    }
    async function onAuth(event) {
      if (event.detail === 401) {
        setMe(null);
        setTab(null);
        setNotice(null);
        setLoginMessage('Phiên đăng nhập đã hết hạn.');
      } else {
        try {
          await reloadMe();
        } catch (error) {
          if (error.response?.status !== 401) notify(errorMessage(error), 'error');
        }
      }
    }
    window.addEventListener('rbac:auth', onAuth);
    void restore();
    return () => {
      window.removeEventListener('rbac:auth', onAuth);
      window.clearTimeout(noticeTimer.current);
    };
  }, [notify, reloadMe]);

  async function login(email, password) {
    setLoginMessage('');
    const { data } = await api.post('/auth/tokens', { grantType: 'password', email, password });
    sessionStorage.setItem(tokenKey, data.accessToken);
    try {
      await reloadMe();
    } catch (error) {
      sessionStorage.removeItem(tokenKey);
      throw error;
    }
  }

  function logout() {
    sessionStorage.removeItem(tokenKey);
    setMe(null);
    setNotice(null);
    setTab(null);
    setLoginMessage('');
  }

  if (busy) return <main className="loadingScreen" role="status">Đang tải phiên làm việc…</main>;
  if (!me) return <Login onLogin={login} message={loginMessage} />;

  const visibleTabs = tabs.filter((item) => !item.permission || me.permissions.includes(item.permission));
  const current = visibleTabs.find((item) => item.id === tab)?.id ?? visibleTabs[0].id;
  const pageProps = { me, notify, reloadMe };

  return <div className="shell">
    <aside className="rail">
      <div className="railBrand"><BrandMark /><span>Phân quyền RBAC</span></div>
      <nav aria-label="Menu chính">
        {visibleTabs.map((item) => <button key={item.id} type="button" className={current === item.id ? 'navItem current' : 'navItem'}
          aria-current={current === item.id ? 'page' : undefined} onClick={() => setTab(item.id)}>
          <span aria-hidden="true">{item.symbol}</span>{item.label}
        </button>)}
      </nav>
      <div className="railFooter">
        <span className="avatar" aria-hidden="true">{me.fullName.charAt(0).toUpperCase()}</span>
        <div><strong>{me.fullName}</strong><small>{me.email}</small></div>
      </div>
    </aside>
    <div className="mainShell">
      <header className="topbar"><span>{me.roles.map((role) => role.name).join(' · ') || 'Tài khoản'}</span>
        <button type="button" className="button secondary" onClick={logout}>Đăng xuất</button></header>
      <main className="mainContent">
        {current === 'users' && <UsersPage {...pageProps} />}
        {current === 'roles' && <RolesPage {...pageProps} />}
        {current === 'profile' && <Profile me={me} />}
      </main>
    </div>
    {notice && <div className={'toast ' + notice.kind} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.message}</div>}
  </div>;
}

function BrandMark() {
  return <span className="brandMark" aria-hidden="true"><i /><i /><i /><i /></span>;
}

function Login({ onLogin, message }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const input = new FormData(event.currentTarget);
    try {
      await onLogin(input.get('email').trim().toLowerCase(), input.get('password'));
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return <main className="loginScreen">
    <section className="loginCard" aria-labelledby="loginTitle">
      <BrandMark />
      <h1 id="loginTitle">Đăng nhập</h1>
      <p className="muted">Quản lý người dùng và phân quyền</p>
      <form onSubmit={submit}>
        <label className="field">Email<input name="email" type="email" required autoComplete="username" placeholder="name@example.com" /></label>
        <label className="field">Mật khẩu<input name="password" type="password" required autoComplete="current-password" /></label>
        {(error || message) && <p className="fieldError" role="alert">{error || message}</p>}
        <button className="button primary full" type="submit" disabled={busy}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</button>
      </form>
    </section>
  </main>;
}

function useList(endpoint, filters, notify) {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(emptyList);
  const [loading, setLoading] = useState(true);
  const filtersKey = JSON.stringify(filters);

  useEffect(() => {
    const normalized = search.trim();
    const timer = window.setTimeout(() => {
      setQ(normalized.length >= 2 ? normalized : '');
      setPage(1);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      try {
        const { data } = await api.get(endpoint, { signal: controller.signal, params: {
          ...JSON.parse(filtersKey), page, limit, ...(q ? { q } : {})
        } });
        if (page > Math.max(1, data.meta.totalPages)) setPage(Math.max(1, data.meta.totalPages));
        else setResult(data);
      } catch (error) {
        if (error.code !== 'ERR_CANCELED' && error.response?.status !== 401) notify(errorMessage(error), 'error');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [endpoint, filtersKey, page, limit, q, revision, notify]);

  return { ...result, page, limit, loading, search, setSearch, setPage,
    setLimit: (value) => { setLimit(value); setPage(1); }, refresh: () => setRevision((value) => value + 1) };
}

function Pager({ list }) {
  return <div className="pager">
    <label>Dòng mỗi trang <select aria-label="Dòng mỗi trang" value={list.limit} onChange={(event) => list.setLimit(Number(event.target.value))}>
      {[5, 10, 20].map((number) => <option key={number}>{number}</option>)}
    </select></label>
    <div className="pageButtons">
      <button type="button" className="button secondary" disabled={list.loading || list.page <= 1} onClick={() => list.setPage(list.page - 1)}>Trước</button>
      <span>Trang {list.page}/{list.meta.totalPages || 1} · Tổng {list.meta.totalItems}</span>
      <button type="button" className="button secondary" disabled={list.loading || list.page >= list.meta.totalPages} onClick={() => list.setPage(list.page + 1)}>Sau</button>
    </div>
  </div>;
}

function heading(title, count, action) {
  return <div className="pageHead"><div><h1>{title}</h1>{count !== undefined && <span className="muted">{count} {title.toLowerCase()}</span>}</div>{action}</div>;
}

function EmptyRow({ cols, loading }) {
  return <tr><td colSpan={cols} className="empty">{loading ? 'Đang tải…' : 'Không có kết quả.'}</td></tr>;
}

function Status({ status }) {
  return <span className={'badge ' + status}>{status === 'locked' ? 'Đã khóa' : 'Hoạt động'}</span>;
}

function Badges({ values }) {
  return values.length ? <div className="badges">{values.map((label) => <span key={label} className="badge">{label}</span>)}</div> : <span className="muted">—</span>;
}

function UsersPage({ me, notify, reloadMe }) {
  const [filter, setFilter] = useState({});
  const [roles, setRoles] = useState([]);
  const [modal, setModal] = useState(null);
  const [pendingDetail, setPendingDetail] = useState(false);
  const [rowBusy, setRowBusy] = useState(null);
  const list = useList('/users', filter, notify);
  const can = (permission) => me.permissions.includes(permission);
  const readRoles = can('roles:read');
  const canAssign = readRoles && can('roles:assign');

  useEffect(() => {
    let active = true;
    async function load() {
      if (!readRoles) { setRoles([]); return; }
      try {
        const response = await allRoles();
        if (active) setRoles(response);
      } catch (error) {
        if (active && error.response?.status !== 401) notify(errorMessage(error), 'error');
      }
    }
    void load();
    return () => { active = false; };
  }, [readRoles, notify]);

  function changeFilter(key, value) {
    setFilter((current) => ({ ...current, [key]: value || undefined }));
    list.setPage(1);
  }

  async function openUser(user, type) {
    setPendingDetail(true);
    try {
      const { data } = await api.get('/users/' + user.id + (type === 'assign' ? '/roles' : ''));
      setModal({ type, user: type === 'assign' ? { ...user, roles: data.data } : data });
    } catch (error) {
      handleFailure(error);
    } finally {
      setPendingDetail(false);
    }
  }

  function handleFailure(error) {
    if (error.response?.status === 404) list.refresh();
    if (error.response?.status !== 401) notify(errorMessage(error), 'error');
  }

  function saved(message) {
    setModal(null);
    list.refresh();
    notify(message);
  }

  async function changeStatus(user) {
    setRowBusy(user.id);
    try {
      await api.patch('/users/' + user.id, { status: user.status === 'active' ? 'locked' : 'active' });
      list.refresh();
      notify('Đã cập nhật trạng thái tài khoản.');
    } catch (error) {
      handleFailure(error);
    } finally {
      setRowBusy(null);
    }
  }

  async function removeUser() {
    try {
      await api.delete('/users/' + modal.user.id);
      saved('Đã xóa người dùng.');
    } catch (error) {
      handleFailure(error);
      throw error;
    }
  }

  const hasActions = can('users:update') || canAssign || can('users:delete');
  return <>
    {heading('Người dùng', list.meta.totalItems, can('users:create') && <button className="button primary" onClick={() => setModal({ type: 'edit' })}>+ Thêm người dùng</button>)}
    <section className="panel" aria-label="Danh sách người dùng">
      <div className="toolbar">
        <input className="search" type="search" aria-label="Tìm người dùng" placeholder="Tìm theo họ tên hoặc email" maxLength={100} value={list.search} onChange={(e) => list.setSearch(e.target.value)} />
        <select aria-label="Lọc trạng thái" value={filter.status ?? ''} onChange={(e) => changeFilter('status', e.target.value)}>
          <option value="">Mọi trạng thái</option><option value="active">Hoạt động</option><option value="locked">Đã khóa</option>
        </select>
        {readRoles && <select aria-label="Lọc vai trò" value={filter.roleId ?? ''} onChange={(e) => changeFilter('roleId', e.target.value)}>
          <option value="">Mọi vai trò</option>{roles.map((role) => <option value={role.id} key={role.id}>{role.name}</option>)}
        </select>}
        <select aria-label="Sắp xếp người dùng" value={filter.sort ?? '-createdAt'} onChange={(e) => changeFilter('sort', e.target.value)}>
          <option value="-createdAt">Mới nhất</option><option value="fullName">Theo họ tên</option><option value="email">Theo email</option><option value="-lastLoginAt">Đăng nhập gần nhất</option>
        </select>
      </div>
      <div className="tableScroll" aria-busy={list.loading}><table>
        <thead><tr><th>STT</th><th>Họ tên</th><th>Email</th><th>Vai trò</th><th>Trạng thái</th>{hasActions && <th>Thao tác</th>}</tr></thead>
        <tbody>{list.data.length === 0 && <EmptyRow cols={hasActions ? 6 : 5} loading={list.loading} />}
          {list.data.map((user, index) => <tr key={user.id}>
            <td className="muted">{(list.page - 1) * list.limit + index + 1}</td>
            <td><button className="textButton userName" disabled={pendingDetail} onClick={() => void openUser(user, 'view')}>{user.fullName}</button>{user.id === me.id && <small className="muted"> (bạn)</small>}</td>
            <td>{user.email}</td><td><Badges values={user.roles.map((role) => role.name)} /></td><td><Status status={user.status} /></td>
            {hasActions && <td><div className="actions">
              {can('users:update') && <button className="textButton" disabled={pendingDetail} onClick={() => void openUser(user, 'edit')}>Sửa</button>}
              {canAssign && <button className="textButton" disabled={pendingDetail} onClick={() => void openUser(user, 'assign')}>Vai trò</button>}
              {can('users:update') && <button className="textButton" disabled={user.id === me.id || Boolean(rowBusy)} onClick={() => void changeStatus(user)}>{user.status === 'locked' ? 'Mở khóa' : 'Khóa'}</button>}
              {can('users:delete') && <button className="textButton dangerText" disabled={user.id === me.id} onClick={() => setModal({ type: 'delete', user })}>Xóa</button>}
            </div></td>}
          </tr>)}
        </tbody>
      </table></div>
      <Pager list={list} />
    </section>
    {modal?.type === 'view' && <Dialog title="Chi tiết người dùng" onClose={() => setModal(null)}><Profile me={modal.user} inDialog /></Dialog>}
    {modal?.type === 'edit' && <UserForm user={modal.user} roleOptions={canAssign ? roles : []} me={me} onClose={() => setModal(null)} onSaved={saved} onMissing={list.refresh} />}
    {modal?.type === 'assign' && <AssignRoles user={modal.user} roles={roles} me={me} onClose={() => setModal(null)} onRefresh={list.refresh} onSaved={saved} reloadMe={reloadMe} />}
    {modal?.type === 'delete' && <Confirm title="Xóa người dùng" onClose={() => setModal(null)} action={removeUser}>Xóa tài khoản {modal.user.fullName} khỏi danh sách?</Confirm>}
  </>;
}

function Dialog({ title, children, onClose, busy = false }) {
  const ref = useRef();
  const titleId = React.useId();
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return <dialog ref={ref} aria-labelledby={titleId} onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }}>
    <div className="dialogHeading"><h2 id={titleId}>{title}</h2><button className="iconButton" type="button" aria-label="Đóng" disabled={busy} onClick={onClose}>×</button></div>
    {children}
  </dialog>;
}

function FormFooter({ onClose, busy, text = 'Lưu' }) {
  return <div className="dialogFooter"><button type="button" className="button secondary" onClick={onClose} disabled={busy}>Hủy</button>
    <button type="submit" className={'button ' + (text === 'Xóa' ? 'danger' : 'primary')} disabled={busy}>{busy ? 'Đang gửi…' : text}</button></div>;
}

function Field({ name, label, errors, ...input }) {
  return <label className="field">{label}<input name={name} aria-invalid={Boolean(errors[name])} {...input} />
    {errors[name] && <small className="fieldError">{errors[name]}</small>}</label>;
}

function RoleChecks({ roles, checked, setChecked, me, original = [], self = false }) {
  return <fieldset className="checks"><legend>Vai trò</legend>
    {roles.map((role) => {
      const exceeds = role.permissions.some((code) => !me.permissions.includes(code));
      const disabled = exceeds || (self && original.includes(role.id));
      return <label key={role.id} className="check"><input type="checkbox" checked={checked.includes(role.id)} disabled={disabled}
        onChange={(e) => setChecked((current) => e.target.checked ? [...current, role.id] : current.filter((id) => id !== role.id))} />
        <span>{role.name}<small>{exceeds ? 'Vượt quyền của bạn' : self && disabled ? 'Vai trò của chính bạn' : role.permissions.length + ' quyền'}</small></span></label>;
    })}
  </fieldset>;
}

function UserForm({ user, roleOptions, me, onClose, onSaved, onMissing }) {
  const [roles, setRoles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  async function submit(event) {
    event.preventDefault();
    setMessage('');
    const form = new FormData(event.currentTarget);
    const fullName = form.get('fullName').trim();
    const phone = form.get('phone').trim() || null;
    const email = form.get('email').trim().toLowerCase();
    const invalid = {};
    if (fullName.length < 2 || fullName.length > 100) invalid.fullName = 'Họ tên cần từ 2 đến 100 ký tự.';
    if (!/^\S+@\S+\.\S+$/.test(email)) invalid.email = 'Email không đúng định dạng.';
    if (phone && !/^\+[1-9]\d{7,14}$/.test(phone)) invalid.phone = 'Dùng số E.164, ví dụ +84912345678.';
    let body = { fullName, phone, email };
    if (!user) {
      const password = form.get('password');
      if (!/^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(password) || new TextEncoder().encode(password).length > 72) {
        invalid.password = 'Tối thiểu 8 ký tự, có chữ hoa, số, ký tự đặc biệt và tối đa 72 byte.';
      }
      body = { ...body, password, ...(roles.length ? { roleIds: roles } : {}) };
    } else body = Object.fromEntries(Object.entries(body).filter(([key, value]) => value !== user[key]));
    setErrors(invalid);
    if (Object.keys(invalid).length) return;
    if (user && !Object.keys(body).length) { onClose(); return; }
    setBusy(true);
    try {
      if (user) await api.patch('/users/' + user.id, body);
      else await api.post('/users', body);
      onSaved(user ? 'Đã cập nhật người dùng.' : 'Đã thêm người dùng.');
    } catch (error) {
      if (error.response?.status === 404) onMissing();
      const issues = fieldsFrom(error);
      setErrors(issues);
      if (!Object.keys(issues).length) setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return <Dialog title={user ? 'Sửa người dùng' : 'Thêm người dùng'} onClose={onClose} busy={busy}>
    <form className="dialogBody" onSubmit={submit} noValidate>
      <Field name="email" type="email" label="Email *" defaultValue={user?.email} errors={errors} required />
      <Field name="fullName" label="Họ tên *" defaultValue={user?.fullName} errors={errors} required />
      <Field name="phone" type="tel" label="Số điện thoại" defaultValue={user?.phone ?? ''} placeholder="+84912345678" errors={errors} />
      {!user && <Field name="password" type="password" label="Mật khẩu *" autoComplete="new-password" errors={errors} required />}
      {!user && roleOptions.length > 0 && <RoleChecks roles={roleOptions} checked={roles} setChecked={setRoles} me={me} />}
      {message && <p role="alert" className="fieldError">{message}</p>}
      <FormFooter onClose={onClose} busy={busy} />
    </form>
  </Dialog>;
}

function AssignRoles({ user, roles, me, onClose, onRefresh, onSaved, reloadMe }) {
  const [original, setOriginal] = useState(user.roles.map((role) => role.id));
  const [selected, setSelected] = useState(original);
  const [busy, setBusy] = useState(false);
  const [failures, setFailures] = useState([]);

  async function submit(event) {
    event.preventDefault();
    const changes = [...selected.filter((id) => !original.includes(id)).map((id) => ({ id, assign: true })),
      ...original.filter((id) => !selected.includes(id)).map((id) => ({ id, assign: false }))];
    if (!changes.length) { onClose(); return; }
    setBusy(true);
    setFailures([]);
    try {
      const results = await Promise.allSettled(changes.map(({ id, assign }) => {
        const url = '/users/' + user.id + '/roles/' + id;
        return assign ? api.put(url) : api.delete(url);
      }));
      const current = new Set(original);
      const issues = [];
      results.forEach((result, index) => {
        const { id, assign } = changes[index];
        if (result.status === 'rejected') {
          const label = roles.find((role) => role.id === id)?.name ?? id;
          issues.push(label + ' — ' + errorMessage(result.reason));
        } else if (assign) current.add(id);
        else current.delete(id);
      });
      setOriginal([...current]);
      onRefresh();
      if (issues.length) setFailures(issues);
      else onSaved('Đã lưu vai trò.');
      if (me.id === user.id) await reloadMe();
    } catch (error) {
      setFailures([errorMessage(error)]);
    } finally {
      setBusy(false);
    }
  }

  return <Dialog title={'Vai trò của ' + user.fullName} onClose={onClose} busy={busy}>
    <form className="dialogBody" onSubmit={submit}>
      <RoleChecks roles={roles} checked={selected} setChecked={setSelected} me={me} original={original} self={me.id === user.id} />
      {failures.length > 0 && <ul className="fieldError" role="alert">{failures.map((failure) => <li key={failure}>{failure}</li>)}</ul>}
      <FormFooter onClose={onClose} busy={busy} />
    </form>
  </Dialog>;
}

function Confirm({ title, children, onClose, action }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try { await action(); } catch (error) { setError(errorMessage(error)); } finally { setBusy(false); }
  }
  return <Dialog title={title} onClose={onClose} busy={busy}><form className="dialogBody" onSubmit={submit}>
    <p>{children}</p>{error && <p className="fieldError" role="alert">{error}</p>}
    <FormFooter busy={busy} onClose={onClose} text="Xóa" />
  </form></Dialog>;
}

function RolesPage({ me, notify, reloadMe }) {
  const list = useList('/roles', {}, notify);
  const [catalog, setCatalog] = useState([]);
  const [modal, setModal] = useState(null);
  const can = (permission) => me.permissions.includes(permission);
  const canReadPermissions = can('permissions:read');

  useEffect(() => {
    let active = true;
    async function load() {
      if (!canReadPermissions) { setCatalog([]); return; }
      try {
        const { data } = await api.get('/permissions');
        if (active) setCatalog(data.data);
      } catch (error) {
        if (active && error.response?.status !== 401) notify(errorMessage(error), 'error');
      }
    }
    void load();
    return () => { active = false; };
  }, [canReadPermissions, notify]);

  function saved(message) {
    setModal(null);
    list.refresh();
    notify(message);
  }

  async function removeRole() {
    try {
      await api.delete('/roles/' + modal.role.id);
      saved('Đã xóa vai trò.');
    } catch (error) {
      if (error.response?.status === 404) list.refresh();
      throw error;
    }
  }

  const hasActions = can('roles:update') || can('roles:delete');
  return <>
    {heading('Vai trò', list.meta.totalItems, can('roles:create') && <button className="button primary" onClick={() => setModal({ type: 'edit' })}>+ Thêm vai trò</button>)}
    <section className="panel" aria-label="Danh sách vai trò">
      <div className="toolbar"><input type="search" className="search" aria-label="Tìm vai trò" placeholder="Tìm theo mã hoặc tên vai trò" maxLength={100} value={list.search} onChange={(e) => list.setSearch(e.target.value)} /></div>
      <div className="tableScroll" aria-busy={list.loading}><table>
        <thead><tr><th>Mã</th><th>Tên vai trò</th><th>Quyền</th><th>Người dùng</th><th>Loại</th>{hasActions && <th>Thao tác</th>}</tr></thead>
        <tbody>{list.data.length === 0 && <EmptyRow cols={hasActions ? 6 : 5} loading={list.loading} />}
          {list.data.map((role) => <tr key={role.id}>
            <td><code>{role.code}</code></td><td><strong>{role.name}</strong>{role.description && <small className="description">{role.description}</small>}</td>
            <td><Badges values={role.permissions} /></td><td>{role.userCount}</td><td><span className={'badge ' + (role.isSystem ? 'system' : '')}>{role.isSystem ? 'Hệ thống' : 'Tùy chỉnh'}</span></td>
            {hasActions && <td><div className="actions">
              {can('roles:update') && <button className="textButton" onClick={() => setModal({ type: 'edit', role })}>Sửa</button>}
              {can('roles:delete') && !role.isSystem && <button className="textButton dangerText" onClick={() => setModal({ type: 'delete', role })}>Xóa</button>}
            </div></td>}
          </tr>)}
        </tbody>
      </table></div>
      <Pager list={list} />
    </section>
    {modal?.type === 'edit' && <RoleForm role={modal.role} catalog={catalog} me={me} onClose={() => setModal(null)} onRefresh={list.refresh} onSaved={saved} reloadMe={reloadMe} />}
    {modal?.type === 'delete' && <Confirm title="Xóa vai trò" onClose={() => setModal(null)} action={removeRole}>Xóa vai trò {modal.role.name}?</Confirm>}
  </>;
}

function RoleForm({ role, catalog, me, onClose, onRefresh, onSaved, reloadMe }) {
  const [current, setCurrent] = useState(role);
  const [checked, setChecked] = useState(role?.permissions ?? []);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const groups = new Map();
  for (const item of catalog) {
    if (!groups.has(item.resource)) groups.set(item.resource, []);
    groups.get(item.resource).push(item);
  }

  async function submit(event) {
    event.preventDefault();
    setMessage('');
    const values = new FormData(event.currentTarget);
    const name = values.get('name').trim();
    const description = values.get('description').trim() || null;
    const code = current ? current.code : values.get('code').trim();
    const invalid = {};
    if (name.length < 2 || name.length > 100) invalid.name = 'Tên vai trò cần từ 2 đến 100 ký tự.';
    if (!current && !/^[a-z][a-z0-9-]{2,49}$/.test(code)) invalid.code = 'Mã cần bắt đầu bằng chữ thường, có từ 3 đến 50 ký tự.';
    setErrors(invalid);
    if (Object.keys(invalid).length) return;
    setBusy(true);
    try {
      if (!current) {
        await api.post('/roles', { code, name, description, permissions: checked });
      } else {
        const url = '/roles/' + current.id;
        const patch = Object.fromEntries(Object.entries({ name, description }).filter(([key, value]) => value !== current[key]));
        if (Object.keys(patch).length) {
          const { data } = await api.patch(url, patch);
          setCurrent(data);
          onRefresh();
        }
        const changes = checked.length !== current.permissions.length || checked.some((permission) => !current.permissions.includes(permission));
        if (!current.isSystem && changes) await api.put(url + '/permissions', { permissions: checked });
      }
      await reloadMe();
      onSaved(current ? 'Đã cập nhật vai trò.' : 'Đã thêm vai trò.');
    } catch (error) {
      if (error.response?.status === 404) onRefresh();
      const issues = fieldsFrom(error);
      setErrors(issues);
      if (!Object.keys(issues).length) setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return <Dialog title={current ? 'Sửa vai trò' : 'Thêm vai trò'} busy={busy} onClose={onClose}>
    <form className="dialogBody" onSubmit={submit} noValidate>
      {!current && <Field name="code" label="Mã vai trò *" placeholder="tro-giang" errors={errors} />}
      <Field name="name" label="Tên vai trò *" defaultValue={role?.name} errors={errors} />
      <label className="field">Mô tả<textarea name="description" rows="2" defaultValue={role?.description ?? ''} /></label>
      {current?.isSystem && <p className="muted">Bộ quyền của vai trò hệ thống được bảo vệ.</p>}
      {[...groups].map(([resource, permissions]) => <fieldset className="checks" key={resource}><legend>{resource}</legend>
        {permissions.map((permission) => <label className="check" key={permission.code}>
          <input type="checkbox" checked={checked.includes(permission.code)} disabled={current?.isSystem || !me.permissions.includes(permission.code)}
            onChange={(event) => setChecked((values) => event.target.checked ? [...values, permission.code] : values.filter((code) => code !== permission.code))} />
          <span>{permission.description}<small>{permission.code}</small></span></label>)}
      </fieldset>)}
      {message && <p className="fieldError" role="alert">{message}</p>}
      <FormFooter onClose={onClose} busy={busy} />
    </form>
  </Dialog>;
}

function Profile({ me, inDialog = false }) {
  const profile = <><dl className="profileGrid">
    <div><dt>Họ tên</dt><dd>{me.fullName}</dd></div><div><dt>Email</dt><dd>{me.email}</dd></div>
    <div><dt>Số điện thoại</dt><dd>{me.phone || '—'}</dd></div><div><dt>Trạng thái</dt><dd><Status status={me.status} /></dd></div>
    <div><dt>Vai trò</dt><dd><Badges values={me.roles.map((role) => role.name)} /></dd></div>
  </dl>{me.permissions && <section className="profilePerms"><h2>Quyền hiệu lực</h2>
    {me.permissions.length ? <Badges values={me.permissions} /> : <p className="muted">Tài khoản không có quyền quản trị.</p>}
  </section>}</>;
  return inDialog ? <div className="dialogBody">{profile}</div> : <>{heading('Hồ sơ của tôi')}<div className="panel profile">{profile}</div></>;
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
