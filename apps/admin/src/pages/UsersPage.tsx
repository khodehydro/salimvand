import { FormEvent, useEffect, useMemo, useState } from 'react';
import '../products-workspace.css';
import './users-workspace.css';
import { formatJalaliDate, formatPersianNumber, formatRial } from '@salimvand/shared';
import { api } from '../lib/api';
import {
  PwBadge,
  PwButton,
  PwIcon,
  PwIconButton,
  PwKpiCard,
  PwModalBackdrop,
  PwSegmented,
  type PwTone,
} from '../components/products-ui';

type User = {
  id: string;
  name: string;
  username: string;
  role: string;
  mobile?: string | null;
  isActive: boolean;
  lastLoginAt?: string | null;
};

type Activity = {
  user: User;
  auditLogs: Array<{ id: string | number; action: string; entityType: string; createdAt: string }>;
  transactions: Array<{
    id: string | number;
    type: string;
    quantityChange: number;
    createdAt: string;
    item?: { product?: { name?: string } };
  }>;
  invoices: Array<{
    id: string;
    number: string;
    total: string | number;
    status: string;
    issuedAt: string;
  }>;
};

type StatusFilter = 'all' | 'active' | 'inactive';

const roleLabels: Record<string, string> = {
  super_admin: 'مدیر کل',
  manager: 'مدیر',
  seller: 'فروشنده',
  warehouse: 'انباردار',
  accountant: 'حسابدار',
  wholesale: 'خریدار عمده',
};

const roleDescriptions: Record<string, string> = {
  super_admin: 'دسترسی کامل به تمام بخش‌ها، تنظیمات سیستم، کاربران و پشتیبان‌گیری',
  manager: 'مدیریت فروش، فاکتورها، محصولات، انبار، خرید، گزارش‌ها و صندوق',
  seller: 'صدور و پیگیری فاکتورها، ثبت مشتریان و مشاهدهٔ موجودی کالاها',
  warehouse: 'کنترل موجودی انبار، قفسه‌بندی، ورود و خروج کالاها و برچسب‌ها',
  accountant: 'مدیریت مالی، فاکتورها، چک‌ها، گزارش‌ها و صندوق فروشگاه',
  wholesale: 'دسترسی به لیست محصولات و قیمت‌های عمدهٔ فروشگاه',
};

const roleBadgeTone = (role: string): PwTone => {
  if (role === 'super_admin') return 'brand';
  if (role === 'manager' || role === 'accountant') return 'ok';
  if (role === 'warehouse') return 'warn';
  return 'neutral';
};

const transactionLabels: Record<string, string> = {
  initial: 'موجودی اولیه',
  purchase: 'ورود کالا',
  sale: 'فروش',
  return: 'مرجوعی',
  adjustment: 'اصلاح موجودی',
  transfer: 'جابه‌جایی قفسه',
};

const initialForm = { name: '', username: '', password: '', role: 'seller', mobile: '' };

export function UsersPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [form, setForm] = useState(initialForm);
  const [createOpen, setCreateOpen] = useState(false);
  const [showCreatePwd, setShowCreatePwd] = useState(false);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [editing, setEditing] = useState<User | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showEditPwd, setShowEditPwd] = useState(false);
  const [confirmToggleUser, setConfirmToggleUser] = useState<User | null>(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'ok' | 'danger' | 'info'>('ok');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(true);

  const notify = (text: string, tone: 'ok' | 'danger' | 'info' = 'ok') => {
    setMessage(text);
    setMessageTone(tone);
  };

  const load = async () => {
    setRefreshing(true);
    try {
      setUsers((await api<{ data: User[] }>('/users')).data);
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const stats = useMemo(() => {
    const active = users.filter((u) => u.isActive).length;
    const inactive = users.length - active;
    const distinctRoles = new Set(users.map((u) => u.role)).size;
    return { total: users.length, active, inactive, distinctRoles };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((user) => {
      if (roleFilter !== 'all' && user.role !== roleFilter) return false;
      if (statusFilter === 'active' && !user.isActive) return false;
      if (statusFilter === 'inactive' && user.isActive) return false;
      if (!q) return true;
      const hay = `${user.name} ${user.username} ${user.mobile ?? ''} ${roleLabels[user.role] ?? user.role}`.toLowerCase();
      return hay.includes(q);
    });
  }, [users, search, roleFilter, statusFilter]);

  const roleCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const user of users) {
      map[user.role] = (map[user.role] ?? 0) + 1;
    }
    return map;
  }, [users]);

  const openCreate = () => {
    setForm(initialForm);
    setShowCreatePwd(false);
    setCreateOpen(true);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true);
    try {
      await api('/users', { method: 'POST', body: JSON.stringify(form) });
      notify('کاربر جدید با موفقیت ایجاد شد.', 'ok');
      setForm(initialForm);
      setCreateOpen(false);
      await load();
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setLoading(false);
    }
  };

  const executeToggle = async (user: User) => {
    setLoading(true);
    try {
      await api(`/users/${user.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !user.isActive }),
      });
      notify(
        `حساب ${user.name} ${user.isActive ? 'غیرفعال' : 'فعال'} شد.`,
        'ok',
      );
      setConfirmToggleUser(null);
      await load();
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setLoading(false);
    }
  };

  const openEdit = (user: User) => {
    setEditing(user);
    setEditName(user.name);
    setEditRole(user.role);
    setNewPassword('');
    setShowEditPwd(false);
  };

  const saveEdit = async () => {
    if (!editing) return;
    if (!editName.trim()) {
      notify('نام نمایشی الزامی است.', 'danger');
      return;
    }
    if (newPassword && newPassword.length < 10) {
      notify('رمز جدید باید حداقل ۱۰ کاراکتر باشد.', 'danger');
      return;
    }
    setLoading(true);
    try {
      await api(`/users/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName.trim(),
          role: editRole,
          ...(newPassword ? { password: newPassword } : {}),
        }),
      });
      notify(`اطلاعات ${editName.trim()} به‌روزرسانی شد.`, 'ok');
      setEditing(null);
      await load();
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setLoading(false);
    }
  };

  const showActivity = async (user: User) => {
    setLoading(true);
    try {
      setActivity((await api<{ data: Activity }>(`/users/${user.id}/activity`)).data);
    } catch (error) {
      notify((error as Error).message, 'danger');
    } finally {
      setLoading(false);
    }
  };

  const hasFilters = Boolean(search.trim() || roleFilter !== 'all' || statusFilter !== 'all');

  return (
    <section className="users-workspace">
      {/* 1) Unified Workspace Header */}
      <header className="pw-header">
        <div className="pw-header-title">
          <span className="pw-header-emblem" aria-hidden="true">
            <PwIcon name="shield" size={20} />
          </span>
          <div className="pw-header-text">
            <span className="uw-eyebrow">
              <span>امنیت و کنترل دسترسی</span>
              <span className="uw-eyebrow-sep">·</span>
              <span>مدیریت حساب‌ها و نقش‌ها</span>
            </span>
            <h1>کاربران و نقش‌ها</h1>
            <p className="pw-header-sub">
              ایجاد حساب کاربری، کنترل سطح دسترسی، مشاهدهٔ آخرین ورود و گزارش عملکرد کاربران پنل
            </p>
          </div>
        </div>

        <div className="pw-header-actions">
          <PwBadge tone="brand">{formatPersianNumber(users.length)} کاربر</PwBadge>
          <PwButton
            variant="secondary"
            size="md"
            icon="refresh"
            disabled={refreshing}
            onClick={() => void load()}
          >
            {refreshing ? 'در حال بارگذاری…' : 'به‌روزرسانی'}
          </PwButton>
          <PwButton variant="primary" size="md" icon="user-plus" onClick={openCreate}>
            کاربر جدید
          </PwButton>
        </div>
      </header>

      {/* Notice Banner */}
      {message && (
        <div
          className={`notice is-${messageTone}`}
          role={messageTone === 'danger' ? 'alert' : 'status'}
        >
          <span className="pw-notice-body">
            <PwIcon
              name={
                messageTone === 'danger'
                  ? 'alert'
                  : messageTone === 'ok'
                    ? 'check-circle'
                    : 'info'
              }
              size={16}
            />
            <span>{message}</span>
          </span>
          <PwIconButton icon="x" size="xs" label="بستن پیام" onClick={() => setMessage('')} />
        </div>
      )}

      {/* 2) Unified KPI Strip */}
      <section className="pw-kpis" aria-label="خلاصهٔ وضعیت کاربران">
        <PwKpiCard
          icon="user"
          tone="brand"
          label="کل کاربران"
          value={`${formatPersianNumber(stats.total)} نفر`}
          hint="ثبت‌شده در پنل مدیریت"
          active={statusFilter === 'all' && roleFilter === 'all'}
          onClick={() => {
            setStatusFilter('all');
            setRoleFilter('all');
          }}
        />
        <PwKpiCard
          icon="check-circle"
          tone="ok"
          label="حساب‌های فعال"
          value={`${formatPersianNumber(stats.active)} نفر`}
          hint="مجاز به ورود به پنل"
          active={statusFilter === 'active'}
          onClick={() => setStatusFilter((cur) => (cur === 'active' ? 'all' : 'active'))}
        />
        <PwKpiCard
          icon="ban"
          tone="danger"
          label="حساب‌های غیرفعال"
          value={`${formatPersianNumber(stats.inactive)} نفر`}
          hint="دسترسی مسدودشده"
          alert={stats.inactive > 0}
          active={statusFilter === 'inactive'}
          onClick={() => setStatusFilter((cur) => (cur === 'inactive' ? 'all' : 'inactive'))}
        />
        <PwKpiCard
          icon="key"
          tone="warn"
          label="نقش‌های فعال"
          value={`${formatPersianNumber(stats.distinctRoles)} نقش`}
          hint="سطوح دسترسی تعریف‌شده"
        />
      </section>

      {/* 3) Filter Toolbar */}
      <div className="uw-filter-bar" role="search" aria-label="جست‌وجو و فیلتر کاربران">
        <div className="uw-search-wrap">
          <PwIcon name="search" size={16} />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جست‌وجو بر اساس نام، نام کاربری، موبایل یا نقش…"
            aria-label="جست‌وجوی کاربران"
          />
          {search && (
            <button
              type="button"
              className="uw-search-clear"
              aria-label="پاک کردن جست‌وجو"
              onClick={() => setSearch('')}
            >
              <PwIcon name="x" size={13} />
            </button>
          )}
        </div>

        <div className="uw-filter-controls">
          <select
            className="uw-select"
            aria-label="فیلتر بر اساس نقش"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
          >
            <option value="all">همهٔ نقش‌ها</option>
            {Object.entries(roleLabels).map(([role, label]) => (
              <option value={role} key={role}>
                {label}
              </option>
            ))}
          </select>

          <PwSegmented<StatusFilter>
            value={statusFilter}
            onChange={setStatusFilter}
            ariaLabel="فیلتر وضعیت حساب"
            size="sm"
            options={[
              { value: 'all', label: 'همه' },
              { value: 'active', label: 'فعال' },
              { value: 'inactive', label: 'غیرفعال' },
            ]}
          />

          {hasFilters && (
            <PwButton
              variant="ghost"
              size="sm"
              icon="x"
              onClick={() => {
                setSearch('');
                setRoleFilter('all');
                setStatusFilter('all');
              }}
            >
              پاک کردن فیلترها
            </PwButton>
          )}
        </div>
      </div>

      {/* 4) Users Directory Table Panel */}
      <section className="pw-panel" aria-labelledby="users-table-heading">
        <div className="pw-panel-head">
          <div className="pw-panel-title">
            <span className="pw-panel-icon">
              <PwIcon name="user" size={17} />
            </span>
            <div>
              <h2 id="users-table-heading">فهرست کاربران سیستم</h2>
              <p>
                نمایش {formatPersianNumber(filteredUsers.length)} از{' '}
                {formatPersianNumber(users.length)} حساب ثبت‌شده
              </p>
            </div>
          </div>
          <PwButton variant="secondary" size="sm" icon="user-plus" onClick={openCreate}>
            افزودن کاربر
          </PwButton>
        </div>

        {filteredUsers.length > 0 ? (
          <div className="uw-table-wrap">
            <table className="uw-table">
              <thead>
                <tr>
                  <th>کاربر</th>
                  <th>نام کاربری</th>
                  <th>نقش و دسترسی</th>
                  <th>وضعیت</th>
                  <th>آخرین ورود</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((user) => (
                  <tr key={user.id} className={user.isActive ? '' : 'is-inactive'}>
                    <td>
                      <div className="uw-user-cell">
                        <span
                          className={`uw-avatar ${
                            !user.isActive
                              ? 'is-inactive'
                              : user.role === 'super_admin'
                                ? 'is-role-admin'
                                : ''
                          }`.trim()}
                          aria-hidden="true"
                        >
                          {(user.name || 'ک').trim().slice(0, 1)}
                        </span>
                        <div className="uw-user-meta">
                          <strong>{user.name}</strong>
                          <small>
                            {user.mobile ? (
                              <span dir="ltr">{formatPersianNumber(user.mobile)}</span>
                            ) : (
                              'بدون شماره موبایل'
                            )}
                          </small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <code className="uw-username" dir="ltr">
                        {user.username}
                      </code>
                    </td>
                    <td>
                      <div className="uw-role-cell">
                        <div>
                          <PwBadge tone={roleBadgeTone(user.role)}>
                            {roleLabels[user.role] ?? user.role}
                          </PwBadge>
                        </div>
                        {roleDescriptions[user.role] && (
                          <small>{roleDescriptions[user.role]}</small>
                        )}
                      </div>
                    </td>
                    <td>
                      <PwBadge tone={user.isActive ? 'ok' : 'danger'} dot>
                        {user.isActive ? 'فعال' : 'غیرفعال'}
                      </PwBadge>
                    </td>
                    <td>
                      <span className={`uw-last-login ${user.lastLoginAt ? '' : 'is-never'}`.trim()}>
                        <PwIcon name="clock" size={14} />
                        <span>
                          {user.lastLoginAt
                            ? formatJalaliDate(user.lastLoginAt, 'dateTime')
                            : 'هنوز وارد نشده'}
                        </span>
                      </span>
                    </td>
                    <td>
                      <div className="uw-actions">
                        <PwButton
                          variant="secondary"
                          size="xs"
                          icon="activity"
                          disabled={loading}
                          onClick={() => void showActivity(user)}
                        >
                          فعالیت
                        </PwButton>
                        <PwButton
                          variant="secondary"
                          size="xs"
                          icon="edit"
                          disabled={loading}
                          onClick={() => openEdit(user)}
                        >
                          ویرایش
                        </PwButton>
                        <PwButton
                          variant={user.isActive ? 'danger-ghost' : 'ghost'}
                          size="xs"
                          icon={user.isActive ? 'ban' : 'check-circle'}
                          disabled={loading}
                          onClick={() => setConfirmToggleUser(user)}
                        >
                          {user.isActive ? 'غیرفعال' : 'فعال'}
                        </PwButton>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="pw-empty">
            <span className="pw-empty-icon">
              <PwIcon name="user" size={22} />
            </span>
            <strong>
              {users.length === 0 ? 'هنوز کاربری ثبت نشده است' : 'کاربری با این فیلتر پیدا نشد'}
            </strong>
            <p>
              {users.length === 0
                ? 'با دکمهٔ «کاربر جدید» اولین حساب همکار خود را ایجاد کنید.'
                : 'عبارت جست‌وجو یا فیلتر نقش و وضعیت را تغییر دهید.'}
            </p>
            {users.length === 0 ? (
              <PwButton variant="primary" size="sm" icon="user-plus" onClick={openCreate}>
                ایجاد اولین کاربر
              </PwButton>
            ) : (
              <PwButton
                variant="secondary"
                size="sm"
                icon="x"
                onClick={() => {
                  setSearch('');
                  setRoleFilter('all');
                  setStatusFilter('all');
                }}
              >
                نمایش همهٔ کاربران
              </PwButton>
            )}
          </div>
        )}
      </section>

      {/* 5) Roles & Access Reference Panel */}
      <section className="pw-panel" aria-labelledby="roles-guide-heading">
        <div className="pw-panel-head">
          <div className="pw-panel-title">
            <span className="pw-panel-icon">
              <PwIcon name="key" size={17} />
            </span>
            <div>
              <h2 id="roles-guide-heading">راهنمای نقش‌ها و سطوح دسترسی</h2>
              <p>خلاصهٔ دسترسی‌های هر نقش برای انتخاب دقیق هنگام تعریف یا ویرایش کاربر</p>
            </div>
          </div>
        </div>
        <div className="pw-panel-body">
          <div className="uw-roles-grid">
            {Object.entries(roleLabels).map(([role, label]) => (
              <article className="uw-role-card" key={role}>
                <div className="uw-role-card-head">
                  <PwBadge tone={roleBadgeTone(role)}>{label}</PwBadge>
                  <small style={{ color: 'var(--sv-text-3)', fontSize: 11.5 }}>
                    {formatPersianNumber(roleCounts[role] ?? 0)} کاربر
                  </small>
                </div>
                <p>{roleDescriptions[role] ?? 'سطح دسترسی تعریف‌شده در سامانه'}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 6) Create User Modal */}
      {createOpen && (
        <PwModalBackdrop onClose={() => !loading && setCreateOpen(false)} closeDisabled={loading}>
          <div
            className="pw-modal pw-modal--sm"
            role="dialog"
            aria-modal="true"
            aria-label="ایجاد کاربر جدید"
            onClick={(e) => e.stopPropagation()}
          >
            <form onSubmit={submit}>
              <div className="pw-modal-head">
                <div className="pw-modal-head-main">
                  <span className="pw-modal-head-icon">
                    <PwIcon name="user-plus" size={18} />
                  </span>
                  <div>
                    <h2>ایجاد کاربر جدید</h2>
                    <p>تعریف حساب کاربری جدید با نقش و سطح دسترسی مشخص</p>
                  </div>
                </div>
                <PwIconButton
                  icon="x"
                  label="بستن"
                  disabled={loading}
                  onClick={() => setCreateOpen(false)}
                />
              </div>

              <div className="pw-modal-body">
                <div className="pw-field-grid">
                  <label className="pw-field pw-field--full">
                    <span>نام کامل</span>
                    <input
                      required
                      value={form.name}
                      placeholder="مثلاً احمد رضایی"
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                    />
                  </label>
                  <label className="pw-field">
                    <span>نام کاربری</span>
                    <input
                      required
                      dir="ltr"
                      autoComplete="off"
                      placeholder="ahmad.rezaei"
                      value={form.username}
                      onChange={(e) => setForm({ ...form, username: e.target.value })}
                    />
                  </label>
                  <label className="pw-field">
                    <span>نقش کاربری</span>
                    <select
                      value={form.role}
                      onChange={(e) => setForm({ ...form, role: e.target.value })}
                    >
                      {Object.entries(roleLabels)
                        .filter(([role]) => role !== 'super_admin')
                        .map(([role, label]) => (
                          <option value={role} key={role}>
                            {label}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="pw-field">
                    <span>رمز عبور (حداقل ۱۰ کاراکتر)</span>
                    <div className="uw-pwd-wrap">
                      <input
                        required
                        minLength={10}
                        type={showCreatePwd ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="حداقل ۱۰ کاراکتر"
                        value={form.password}
                        onChange={(e) => setForm({ ...form, password: e.target.value })}
                      />
                      <button
                        type="button"
                        className="uw-pwd-toggle"
                        aria-label={showCreatePwd ? 'مخفی کردن رمز' : 'نمایش رمز'}
                        onClick={() => setShowCreatePwd((v) => !v)}
                      >
                        <PwIcon name={showCreatePwd ? 'eye-off' : 'eye'} size={15} />
                      </button>
                    </div>
                  </label>
                  <label className="pw-field">
                    <span>شماره موبایل (اختیاری)</span>
                    <input
                      dir="ltr"
                      inputMode="tel"
                      placeholder="0912..."
                      value={form.mobile}
                      onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                    />
                  </label>
                </div>
                {roleDescriptions[form.role] && (
                  <p className="pw-notice pw-notice--info">
                    <PwIcon name="info" size={15} />
                    <span>{roleDescriptions[form.role]}</span>
                  </p>
                )}
              </div>

              <div className="pw-modal-foot">
                <PwButton
                  variant="ghost"
                  disabled={loading}
                  onClick={() => setCreateOpen(false)}
                >
                  انصراف
                </PwButton>
                <PwButton type="submit" variant="primary" icon="user-plus" disabled={loading}>
                  {loading ? 'در حال ایجاد…' : 'ایجاد حساب کاربری'}
                </PwButton>
              </div>
            </form>
          </div>
        </PwModalBackdrop>
      )}

      {/* 7) Edit User Modal */}
      {editing && (
        <PwModalBackdrop onClose={() => !loading && setEditing(null)} closeDisabled={loading}>
          <div
            className="pw-modal pw-modal--sm"
            role="dialog"
            aria-modal="true"
            aria-label={`ویرایش کاربر ${editing.name}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pw-modal-head">
              <div className="pw-modal-head-main">
                <span className="pw-modal-head-icon">
                  <PwIcon name="edit" size={18} />
                </span>
                <div>
                  <h2>ویرایش کاربر · {editing.name}</h2>
                  <p dir="ltr" style={{ textAlign: 'right' }}>
                    @{editing.username}
                  </p>
                </div>
              </div>
              <PwIconButton
                icon="x"
                label="بستن"
                disabled={loading}
                onClick={() => setEditing(null)}
              />
            </div>

            <div className="pw-modal-body">
              <div className="pw-field-grid">
                <label className="pw-field">
                  <span>نام نمایشی</span>
                  <input
                    value={editName}
                    placeholder="نامی که در پنل و روی فاکتورها دیده می‌شود"
                    onChange={(e) => setEditName(e.target.value)}
                  />
                </label>
                <label className="pw-field">
                  <span>نقش کاربری</span>
                  <select value={editRole} onChange={(e) => setEditRole(e.target.value)}>
                    {Object.entries(roleLabels).map(([role, label]) => (
                      <option value={role} key={role}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="pw-field pw-field--full">
                  <span>رمز عبور جدید (اختیاری)</span>
                  <div className="uw-pwd-wrap">
                    <input
                      type={showEditPwd ? 'text' : 'password'}
                      minLength={10}
                      autoComplete="new-password"
                      placeholder="خالی بگذارید تا رمز فعلی تغییر نکند (حداقل ۱۰ کاراکتر)"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      className="uw-pwd-toggle"
                      aria-label={showEditPwd ? 'مخفی کردن رمز' : 'نمایش رمز'}
                      onClick={() => setShowEditPwd((v) => !v)}
                    >
                      <PwIcon name={showEditPwd ? 'eye-off' : 'eye'} size={15} />
                    </button>
                  </div>
                </label>
              </div>
            </div>

            <div className="pw-modal-foot">
              <PwButton variant="ghost" disabled={loading} onClick={() => setEditing(null)}>
                انصراف
              </PwButton>
              <PwButton
                variant="primary"
                icon="check-circle"
                disabled={loading}
                onClick={() => void saveEdit()}
              >
                {loading ? 'در حال ذخیره…' : 'ذخیره تغییرات'}
              </PwButton>
            </div>
          </div>
        </PwModalBackdrop>
      )}

      {/* 8) Activity Report Modal */}
      {activity && (
        <PwModalBackdrop onClose={() => setActivity(null)}>
          <div
            className="pw-modal pw-modal--lg"
            role="dialog"
            aria-modal="true"
            aria-label={`گزارش فعالیت ${activity.user.name}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pw-modal-head">
              <div className="pw-modal-head-main">
                <span className="pw-modal-head-icon">
                  <PwIcon name="activity" size={18} />
                </span>
                <div>
                  <h2>گزارش فعالیت کاربر · {activity.user.name}</h2>
                  <p>فاکتورهای اخیر، گردش انبار و تغییرات ثبت‌شده توسط این کاربر</p>
                </div>
              </div>
              <PwIconButton icon="x" label="بستن" onClick={() => setActivity(null)} />
            </div>

            <div className="pw-modal-body">
              <div className="uw-modal-hero">
                <span
                  className={`uw-avatar ${activity.user.role === 'super_admin' ? 'is-role-admin' : ''}`.trim()}
                  aria-hidden="true"
                >
                  {(activity.user.name || 'ک').trim().slice(0, 1)}
                </span>
                <div className="uw-modal-hero-info">
                  <strong>{activity.user.name}</strong>
                  <div className="uw-modal-hero-meta">
                    <code className="uw-username" dir="ltr">
                      {activity.user.username}
                    </code>
                    <PwBadge tone={roleBadgeTone(activity.user.role)}>
                      {roleLabels[activity.user.role] ?? activity.user.role}
                    </PwBadge>
                    <PwBadge tone={activity.user.isActive ? 'ok' : 'danger'} dot>
                      {activity.user.isActive ? 'فعال' : 'غیرفعال'}
                    </PwBadge>
                  </div>
                </div>
              </div>

              <div className="uw-activity-kpis">
                <article className="uw-act-kpi">
                  <small>فاکتور اخیر</small>
                  <strong>{formatPersianNumber(activity.invoices.length)}</strong>
                </article>
                <article className="uw-act-kpi">
                  <small>تراکنش انبار</small>
                  <strong>{formatPersianNumber(activity.transactions.length)}</strong>
                </article>
                <article className="uw-act-kpi">
                  <small>تغییر ثبت‌شده</small>
                  <strong>{formatPersianNumber(activity.auditLogs.length)}</strong>
                </article>
              </div>

              <section className="uw-activity-section">
                <div className="uw-activity-section-head">
                  <h3>
                    <PwIcon name="receipt" size={15} />
                    <span>فاکتورهای صادرشده</span>
                  </h3>
                  <PwBadge tone="neutral">{formatPersianNumber(activity.invoices.length)} مورد</PwBadge>
                </div>
                {activity.invoices.length ? (
                  <div className="uw-activity-list">
                    {activity.invoices.map((invoice) => (
                      <div className="uw-activity-row" key={invoice.id}>
                        <strong>فاکتور {formatPersianNumber(invoice.number)}</strong>
                        <span>{formatRial(Number(invoice.total))}</span>
                        <small style={{ color: 'var(--sv-text-3)' }}>
                          {formatJalaliDate(invoice.issuedAt, 'dateTime')}
                        </small>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="uw-activity-empty">فاکتوری ثبت نشده است.</p>
                )}
              </section>

              <section className="uw-activity-section">
                <div className="uw-activity-section-head">
                  <h3>
                    <PwIcon name="warehouse" size={15} />
                    <span>تراکنش‌های انبار</span>
                  </h3>
                  <PwBadge tone="neutral">
                    {formatPersianNumber(activity.transactions.length)} مورد
                  </PwBadge>
                </div>
                {activity.transactions.length ? (
                  <div className="uw-activity-list">
                    {activity.transactions.map((tx) => (
                      <div className="uw-activity-row" key={String(tx.id)}>
                        <span>
                          <strong>{transactionLabels[tx.type] ?? tx.type}</strong>
                          {tx.item?.product?.name ? ` — ${tx.item.product.name}` : ''}
                        </span>
                        <span className={tx.quantityChange < 0 ? 'uw-delta-neg' : 'uw-delta-pos'}>
                          {tx.quantityChange > 0 ? '+' : ''}
                          {formatPersianNumber(tx.quantityChange)}
                        </span>
                        <small style={{ color: 'var(--sv-text-3)' }}>
                          {formatJalaliDate(tx.createdAt, 'dateTime')}
                        </small>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="uw-activity-empty">تراکنشی در انبار ثبت نشده است.</p>
                )}
              </section>

              <section className="uw-activity-section">
                <div className="uw-activity-section-head">
                  <h3>
                    <PwIcon name="history" size={15} />
                    <span>آخرین تغییرات</span>
                  </h3>
                  <PwBadge tone="neutral">
                    {formatPersianNumber(activity.auditLogs.length)} مورد
                  </PwBadge>
                </div>
                {activity.auditLogs.length ? (
                  <div className="uw-activity-list">
                    {activity.auditLogs.map((log) => (
                      <div className="uw-activity-row" key={String(log.id)}>
                        <strong>
                          {log.action} · {log.entityType}
                        </strong>
                        <small style={{ color: 'var(--sv-text-3)' }}>
                          {formatJalaliDate(log.createdAt, 'dateTime')}
                        </small>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="uw-activity-empty">تغییری ثبت نشده است.</p>
                )}
              </section>
            </div>

            <div className="pw-modal-foot">
              <span />
              <PwButton variant="secondary" onClick={() => setActivity(null)}>
                بستن
              </PwButton>
            </div>
          </div>
        </PwModalBackdrop>
      )}

      {/* 9) Confirm Toggle Active/Inactive Modal */}
      {confirmToggleUser && (
        <PwModalBackdrop
          onClose={() => !loading && setConfirmToggleUser(null)}
          closeDisabled={loading}
        >
          <div
            className="pw-modal pw-modal--sm"
            role="dialog"
            aria-modal="true"
            aria-label={`تغییر وضعیت حساب ${confirmToggleUser.name}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pw-modal-head">
              <div className="pw-modal-head-main">
                <span className="pw-modal-head-icon">
                  <PwIcon
                    name={confirmToggleUser.isActive ? 'ban' : 'check-circle'}
                    size={18}
                  />
                </span>
                <div>
                  <h2>
                    {confirmToggleUser.isActive ? 'غیرفعال‌سازی حساب' : 'فعال‌سازی حساب'}
                  </h2>
                  <p>{confirmToggleUser.name}</p>
                </div>
              </div>
              <PwIconButton
                icon="x"
                label="بستن"
                disabled={loading}
                onClick={() => setConfirmToggleUser(null)}
              />
            </div>
            <div className="pw-modal-body">
              <p className="uw-confirm-text">
                آیا مطمئن هستید که حساب{' '}
                <strong>«{confirmToggleUser.name}»</strong> (
                <code dir="ltr">{confirmToggleUser.username}</code>) باید{' '}
                <strong>{confirmToggleUser.isActive ? 'غیرفعال' : 'فعال'}</strong> شود؟
              </p>
            </div>
            <div className="pw-modal-foot">
              <PwButton
                variant="ghost"
                disabled={loading}
                onClick={() => setConfirmToggleUser(null)}
              >
                انصراف
              </PwButton>
              <PwButton
                variant={confirmToggleUser.isActive ? 'danger' : 'primary'}
                icon={confirmToggleUser.isActive ? 'ban' : 'check-circle'}
                disabled={loading}
                onClick={() => void executeToggle(confirmToggleUser)}
              >
                {loading
                  ? 'در حال اعمال…'
                  : confirmToggleUser.isActive
                    ? 'بله، غیرفعال شود'
                    : 'بله، فعال شود'}
              </PwButton>
            </div>
          </div>
        </PwModalBackdrop>
      )}
    </section>
  );
}
