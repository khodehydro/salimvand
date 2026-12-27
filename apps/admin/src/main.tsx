import { createRoot } from 'react-dom/client';
import {
  CommandPalette,
  ToastStack,
  Icon,
  installDesignSystemCss,
  type PaletteGroup,
} from '@salimvand/ui';
import { DesignSystemRoute } from './DesignSystemRoute';
import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { APP_NAME, type UserRole } from '@salimvand/shared';
import { MediaPage } from './pages/MediaPage';
import { api, downloadFile } from './lib/api';
import { applyStoreFavicon } from './lib/favicon';
import { LoginPage } from './pages/LoginPage';
import { WholesalePage } from './pages/WholesalePage';
import { LabelsPage } from './pages/LabelsPage';
import { ReferencesPage } from './pages/ReferencesPage';
import { DashboardPage } from './pages/DashboardPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AiCopilotPage } from './pages/AiCopilotPage';
import { StocktakePage } from './pages/StocktakePage';
import { AccountingPage } from './pages/AccountingPage';
import { CampaignsPage } from './pages/CampaignsPage';
import { ProductsPage } from './pages/ProductsPage';
import { InvoicesPage } from './pages/InvoicesPage';
import { ReportsPage } from './pages/ReportsPage';
import { CashboxPage } from './pages/CashboxPage';
import { SettingsPage } from './pages/SettingsPage';
import { MessagingPage } from './pages/MessagingPage';
import { UsersPage } from './pages/UsersPage';
import { CustomersPage } from './pages/CustomersPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { PurchasesPage } from './pages/PurchasesPage';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { CapitalHistoryPage } from './pages/CapitalHistoryPage';
import { hashForPage, pageFromHash, type AdminPage as Page } from './lib/admin-route';
import {
  canAccessPage,
  customerCapabilities,
  dashboardCapabilities,
  invoiceCapabilities,
} from './lib/admin-permissions';
import 'vazirmatn/Vazirmatn-font-face.css';
import './styles.css';
import './admin-polish.css';

const ContentStudioPage = lazy(() => import('./pages/ContentStudioPage'));

type NavIconName =
  | 'dashboard'
  | 'ai-copilot'
  | 'analytics'
  | 'invoice'
  | 'customers'
  | 'inventory'
  | 'labels'
  | 'products'
  | 'stocktake'
  | 'wholesale'
  | 'purchases'
  | 'suppliers'
  | 'media'
  | 'studio'
  | 'references'
  | 'reports'
  | 'capital-history'
  | 'accounting'
  | 'campaigns'
  | 'cashbox'
  | 'messaging'
  | 'users'
  | 'audit'
  | 'settings';
type NavItem = { id: Page; label: string; icon: NavIconName };
type NotificationItem = {
  id: string;
  type: string;
  mobile: string | null;
  failedReason: string;
  attemptsMade: number;
};

/** Small inline icons keep the shell visually consistent with the SVG-based
 * reference UI and avoid platform-dependent emoji glyphs in the sidebar. */
function NavIcon({ name }: { name: NavIconName }) {
  const paths: Record<NavIconName, ReactNode> = {
    dashboard: <><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><rect x="14" y="14" width="6" height="6" rx="1" /></>,
    'ai-copilot': <><path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z" /><path d="M5 3v4M3 5h4M19 17v4M17 19h4" /></>,
    analytics: <><path d="M4 4v16h16" /><path d="M8 16v-5M12 16V7M16 16v-3M20 16V10" /></>,
    invoice: <><path d="M6 3h9l3 3v15H6z" /><path d="M15 3v4h4M9 12h6M9 16h6" /></>,
    customers: <><circle cx="9" cy="8" r="3" /><path d="M3 20v-1a6 6 0 0 1 12 0v1M16 5.5a3 3 0 0 1 0 5.5M18 15a4 4 0 0 1 3 4v1" /></>,
    inventory: <><path d="m4 8 8-4 8 4-8 4zM4 8v8l8 4 8-4V8M12 12v8" /></>,
    labels: <><path d="M4 5a2 2 0 0 1 2-2h7l7 7-9 9-7-7z" /><circle cx="8" cy="7" r="1" /></>,
    products: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></>,
    stocktake: <><path d="M3 5v14M8 5v14M12 5v14M17 5v14M21 5v14" /></>,
    wholesale: <><path d="M4 6h16v13H4z" /><path d="M8 6V4h8v2M8 11h8M8 15h5" /></>,
    purchases: <><path d="M5 5h10a3 3 0 0 1 3 3v11M5 5v14a2 2 0 0 0 2 2h11" /><path d="M9 9h5M9 13h5" /></>,
    suppliers: <><path d="M3 7h11v10H3zM14 10h4l3 3v4h-7" /><circle cx="7" cy="19" r="2" /><circle cx="18" cy="19" r="2" /></>,
    media: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8" cy="9" r="2" /><path d="m4 17 5-5 3 3 2-2 6 6" /></>,
    studio: <><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3Z" /><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z" /></>,
    references: <><circle cx="12" cy="12" r="8" /><path d="M4 12h16M12 4a12 12 0 0 1 0 16M12 4a12 12 0 0 0 0 16" /></>,
    reports: <><path d="M5 20V10M12 20V4M19 20v-7" /><path d="M3 20h18" /></>,
    'capital-history': <><path d="M3 18l6-6 4 4 8-8" /><path d="M15 4h6v6" /><path d="M3 21h18" /></>,
    campaigns: <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />,
    accounting: <><line x1="3" y1="22" x2="21" y2="22" /><line x1="6" y1="18" x2="6" y2="11" /><line x1="10" y1="18" x2="10" y2="11" /><line x1="14" y1="18" x2="14" y2="11" /><line x1="18" y1="18" x2="18" y2="11" /><polygon points="12 2 20 7 4 7" /></>,
    cashbox: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M16 12h5v3h-5a1.5 1.5 0 0 1 0-3Z" /><path d="M6 6V4h12v2" /></>,
    messaging: <><path d="M4 5h16v11H8l-4 4z" /><path d="M8 9h8M8 12h5" /></>,
    users: <><circle cx="12" cy="8" r="3" /><path d="M5 20a7 7 0 0 1 14 0M18 6a3 3 0 0 1 3 3" /></>,
    audit: <><circle cx="12" cy="12" r="8" /><path d="M12 7v5l3 2" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="m19 15 1 2-2 2-2-1-2 1-1 2h-2l-1-2-2-1-2 1-2-2 1-2-1-2 1-2-1-2 2-2 2 1 2-1 1-2h2l1 2 2 1 2-1 2 2-1 2 1 2z" /></>,
  };
  return <svg className="nav-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
const navItems: NavItem[] = [
  { id: 'dashboard', label: 'داشبورد', icon: 'dashboard' },
  { id: 'ai-copilot', label: 'دستیار هوشمند و سئو', icon: 'ai-copilot' },
  { id: 'analytics', label: 'آمار و بازدیدها', icon: 'analytics' },
  { id: 'invoices', label: 'فروش و فاکتورها', icon: 'invoice' },
  { id: 'customers', label: 'مشتریان', icon: 'customers' },
  { id: 'labels', label: 'برچسب محصولات', icon: 'labels' },
  { id: 'products', label: 'محصولات و انبار', icon: 'products' },
  { id: 'stocktake', label: 'انبارگردانی و بارکد', icon: 'stocktake' },
  { id: 'wholesale', label: 'لیست محصولات (عمده)', icon: 'products' },
  { id: 'purchases', label: 'خرید و تأمین', icon: 'purchases' },
  { id: 'suppliers', label: 'تأمین‌کنندگان', icon: 'suppliers' },
  { id: 'media', label: 'رسانه‌ها', icon: 'media' },
  { id: 'content-studio', label: 'استودیوی محتوا', icon: 'studio' },
  { id: 'references', label: 'برندها و خودروها', icon: 'references' },
  { id: 'reports', label: 'گزارش‌ها', icon: 'reports' },
  { id: 'capital-history', label: 'روند سرمایه و موجودی', icon: 'capital-history' },
  { id: 'accounting', label: 'حسابداری و خزانه‌داری', icon: 'accounting' },
  { id: 'cashbox', label: 'صندوق و هزینه‌ها', icon: 'cashbox' },
  { id: 'campaigns', label: 'حراج زمان‌دار و پیامک', icon: 'campaigns' },
  { id: 'messaging', label: 'پیامک و کانال\u200cها', icon: 'messaging' },
  { id: 'users', label: 'کاربران', icon: 'users' },
  { id: 'audit', label: 'تاریخچه تغییرات', icon: 'audit' },
  { id: 'settings', label: 'تنظیمات', icon: 'settings' },
];
// Grouping mirrors the documented admin shell: a short primary section,
// the store workflow, then management/system tools. Keep the groups stable so
// the sidebar, mobile navigation and command palette use the same information
// architecture as the UI reference.
const navGroups: Array<{ label: string; ids: Page[] }> = [
  { label: 'اصلی', ids: ['dashboard', 'ai-copilot', 'analytics'] },
  {
    label: 'فروشگاه',
    ids: [
      'products',
      'stocktake',
      'wholesale',
      'labels',
      'invoices',
      'customers',
      'purchases',
      'suppliers',
      'media',
      'content-studio',
      'references',
    ],
  },
  { label: 'مدیریت', ids: ['reports', 'capital-history', 'accounting', 'campaigns', 'cashbox', 'messaging', 'settings', 'users', 'audit'] },
];
const pageTitles: Record<Page, string> = {
  dashboard: 'داشبورد',
  'ai-copilot': 'دستیار هوشمند و سئو',
  analytics: 'آمار و بازدیدها',
  messaging: 'پیامک و کانال\u200cها',
  products: 'محصولات و انبار',
  stocktake: 'انبارگردانی و بارکد',
  wholesale: 'لیست محصولات (عمده)',
  inventory: 'محصولات و انبار',
  labels: 'برچسب محصولات',
  invoices: 'فروش و فاکتورها',
  media: 'رسانه‌ها',
  'content-studio': 'استودیوی تولید محتوا',
  references: 'برندها و خودروها',
  reports: 'گزارش‌ها',
  'capital-history': 'روند سرمایه و موجودی',
  accounting: 'حسابداری و خزانه‌داری',
  campaigns: 'حراج زمان‌دار و پیامک هدفمند',
  cashbox: 'صندوق و هزینه‌های جاری',
  settings: 'تنظیمات سیستم',
  users: 'کاربران و نقش‌ها',
  audit: 'تاریخچه تغییرات',
  customers: 'مشتریان',
  suppliers: 'تأمین‌کنندگان',
  purchases: 'فاکتورهای خرید',
};

function AdminPalette({
  items,
  onSelect,
  onClose,
}: {
  items: NavItem[];
  onSelect: (page: Page, params?: Record<string, string>) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{
    products: Array<{ id: string; name: string; code: string }>;
    customers: Array<{ id: string; name: string; mobile: string }>;
    invoices: Array<{ id: string; number: string; customerName: string | null }>;
  }>({ products: [], customers: [], invoices: [] });
  useEffect(() => {
    if (query.trim().length < 2) {
      setResults({ products: [], customers: [], invoices: [] });
      return;
    }
    const timer = window.setTimeout(() => {
      void api<{
        data: {
          products: Array<{ id: string; name: string; code: string }>;
          customers: Array<{ id: string; name: string; mobile: string }>;
          invoices: Array<{ id: string; number: string; customerName: string | null }>;
        };
      }>(`/search?q=${encodeURIComponent(query)}`)
        .then((response) => setResults(response.data))
        .catch(() => setResults({ products: [], customers: [], invoices: [] }));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query]);
  const pages = items.filter((item) => !query.trim() || item.label.includes(query.trim()));
  const groups: PaletteGroup[] = [
    {
      id: 'pages',
      label: 'صفحه‌ها',
      items: pages.map((item) => ({
        label: item.label,
        detail: 'پرش به صفحه',
        onSelect: () => onSelect(item.id),
      })),
    },
    {
      id: 'products',
      label: 'محصولات',
      items: results.products.map((item) => ({
        label: item.name,
        detail: item.code,
        onSelect: () => onSelect('products', { edit: item.id }),
      })),
    },
    {
      id: 'customers',
      label: 'مشتریان',
      items: results.customers.map((item) => ({
        label: item.name,
        detail: item.mobile,
        onSelect: () => onSelect('customers', { customer: item.id }),
      })),
    },
    {
      id: 'invoices',
      label: 'فاکتورها',
      items: results.invoices.map((item) => ({
        label: item.number,
        detail: item.customerName ?? 'فاکتور',
        onSelect: () => onSelect('invoices', { invoice: item.id }),
      })),
    },
  ];
  return (
    <CommandPalette
      open
      groups={groups}
      onClose={onClose}
      query={query}
      onQueryChange={setQuery}
      filterLocally={false}
    />
  );
}

/** A render crash in one page must show a readable card, never a white screen. */
class PageErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: unknown) {
    console.error('[admin] page render failed:', error);
  }
  render() {
    if (this.state.error)
      return (
        <section style={{ padding: 30 }}>
          <div className="notice">در نمایش این بخش خطایی رخ داد: {this.state.error.message}</div>
          <button
            className="outline"
            style={{ marginTop: 12 }}
            onClick={() => this.setState({ error: null })}
          >
            تلاش دوباره
          </button>
        </section>
      );
    return this.props.children;
  }
}

function App() {
  const [authenticated, setAuthenticated] = useState(() =>
    Boolean(localStorage.getItem('salimvand.accessToken')),
  );
  const [dark, setDark] = useState(() => localStorage.getItem('salimvand.theme') === 'dark');
  const [role, setRole] = useState<UserRole | ''>('');
  const [displayName, setDisplayName] = useState('');
  const [storeLogoUrl, setStoreLogoUrl] = useState('');
  const [page, setPage] = useState<Page>(() => pageFromHash(window.location.hash));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [notificationItems, setNotificationItems] = useState<NotificationItem[]>([]);
  const [dueChecks, setDueChecks] = useState<Array<{ id: string; amount: string; dueDate: string; bank?: string | null; checkNumber?: string | null; customerMobile?: string | null; invoice: { id?: string; number: string; customerName?: string | null; customerMobile?: string | null } }>>([]);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    اصلی: true,
    فروشگاه: true,
    مدیریت: false,
  });
  // Running release, exposed by the API on /health — shown in the sidebar so
  // anyone can verify the last deploy actually landed (source of many
  // "I fixed it but the panel looks the same" reports).
  const [release, setRelease] = useState('');
  const [navCounts, setNavCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    api<{ data?: Record<string, { logoUrl?: string }> }>('/settings')
      .then((result) => setStoreLogoUrl(result.data?.['store.profile']?.logoUrl ?? ''))
      .catch(() => undefined);
    // Browser tab icon: the same operator-configured favicon as the storefront.
    // /public/meta needs no token, so it is also applied on the login screen.
    void applyStoreFavicon();
    api<{ data?: { release?: string } }>('/health')
      .then((result) => setRelease(result.data?.release ?? ''))
      .catch(() => undefined);
    api<{ data?: { products?: number; inventoryItems?: number } }>('/dashboard/summary')
      .then((result) => {
        const data = result.data ?? {};
        setNavCounts({ products: data.products ?? 0, inventory: data.inventoryItems ?? 0 });
      })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('salimvand.theme', dark ? 'dark' : 'light');
  }, [dark]);
  useEffect(() => {
    const onHashChange = () => setPage(pageFromHash(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  useEffect(() => {
    if (!notificationOpen) return;
    void Promise.all([
      api<{ data: NotificationItem[] }>('/notifications/failed?limit=5'),
      api<{ data: Array<{ id: string; amount: string; dueDate: string; bank?: string | null; checkNumber?: string | null; customerMobile?: string | null; invoice: { id?: string; number: string; customerName?: string | null; customerMobile?: string | null } }> }>('/notifications/due-checks'),
    ]).then(([failed, checks]) => { setNotificationItems(failed.data ?? []); setDueChecks(checks.data ?? []); }).catch(() => { setNotificationItems([]); setDueChecks([]); });
  }, [notificationOpen]);
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
  useEffect(() => {
    if (authenticated)
      void api<{ data: { role: UserRole; name?: string } }>('/auth/me')
        .then((result) => { setRole(result.data.role); setDisplayName(result.data.name ?? 'کاربر پنل'); })
        .catch(() => {
          localStorage.removeItem('salimvand.accessToken');
          setAuthenticated(false);
        });
  }, [authenticated]);
  useEffect(() => {
    if (role === 'wholesale' && page !== 'wholesale') {
      navigate('wholesale');
      return;
    }
    if (role && !canAccessPage(role, page)) {
      window.location.hash = hashForPage('dashboard');
      setPage('dashboard');
    }
  }, [role, page]);
  if (!authenticated) return <LoginPage onLogin={() => setAuthenticated(true)} />;
  // The merged «محصولات و انبار» entry is visible to anyone who can reach
  // either half: catalog (manager+) or warehouse (also انباردار).
  const visibleItems = navItems.filter(
    (item) =>
      canAccessPage(role, item.id) ||
      (item.id === 'products' && canAccessPage(role, 'inventory')),
  );
  // Mobile follows the documented daily workflow: dashboard, catalog &
  // warehouse, sales, then customers.
  const mobileItems = ['dashboard', 'products', 'invoices', 'customers']
    .map((id) => visibleItems.find((item) => item.id === id))
    .filter((item): item is NavItem => Boolean(item));
  // Warehouse operators see the stock count on the merged nav entry;
  // manager+ see the catalog count.
  const navCountKey = canAccessPage(role, 'products') ? 'products' : 'inventory';
  const dashboardAccess = dashboardCapabilities(role);
  const invoiceAccess = invoiceCapabilities(role);
  const customerAccess = customerCapabilities(role);
  const exportLabel = page === 'reports' ? 'گزارش' : page === 'inventory' ? 'انبار' : '';
  const exportPath = page === 'reports' ? '/reports/sales/export' : '/reports/inventory/export';
  const exportFile = page === 'reports' ? 'salimvand-sales.csv' : 'salimvand-inventory.csv';
  const navigate = (next: Page, params?: Record<string, string>) => {
    // Merged catalog+warehouse entry: a warehouse operator cannot open the
    // catalog route, so «محصولات و انبار» sends them to #/inventory instead
    // of letting the guard bounce them to the dashboard.
    const target =
      next === 'products' && role && !canAccessPage(role, 'products') && canAccessPage(role, 'inventory')
        ? 'inventory'
        : next;
    window.location.hash = hashForPage(target, params);
    setPage(target);
    setMobileOpen(false);
    setPaletteOpen(false);
  };
  return (
    <div className={`admin ${dark ? 'theme-dark' : ''} ${role === 'wholesale' ? 'wholesale-shell' : ''}`}>
      <aside className={mobileOpen ? 'open' : ''}>
        <div className="aside-brand">
          <span className="brand-mark">{storeLogoUrl ? <img src={storeLogoUrl} alt="فروشگاه سلیم‌وند" /> : 'س'}</span>
          <span>
            <strong>سلیم‌وند</strong>
            <small>ERP فروشگاه</small>
          </span>
          <button
            type="button"
            className="sidebar-close"
            onClick={() => setMobileOpen(false)}
            aria-label="بستن منوی کناری"
          >
            ×
          </button>
        </div>
        <nav>
          {navGroups.map((group) => {
            const groupItems = group.ids
              .map((id) => visibleItems.find((item) => item.id === id))
              .filter((item): item is NavItem => Boolean(item));
            if (!groupItems.length) return null;
            const expanded = expandedGroups[group.label] ?? group.ids.includes(page);
            return (
              <div className={`nav-group ${expanded ? 'expanded' : 'collapsed'}`} key={group.label}>
                <button
                  type="button"
                  className="nav-group-toggle"
                  aria-expanded={expanded}
                  onClick={() =>
                    setExpandedGroups((current) => ({
                      ...current,
                      [group.label]: !expanded,
                    }))
                  }
                >
                  <small>{group.label}</small>
                  <Icon name="chevron-down" size={15} className="nav-group-chevron" />
                </button>
                {expanded && groupItems.map((item) => (
                  <button
                    className={
                      page === item.id || (item.id === 'products' && page === 'inventory')
                        ? 'active'
                        : ''
                    }
                    key={item.id}
                    onClick={() => navigate(item.id)}
                  >
                    <span className="nav-icon"><NavIcon name={item.icon} /></span>
                    {item.label}
                    {item.id === 'products' && navCounts[navCountKey] != null && (
                      <i className="nav-count">{navCounts[navCountKey].toLocaleString('fa-IR')}</i>
                    )}
                  </button>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="aside-footer">
          <span className="online-dot" /> سیستم آنلاین
          {release && <small className="release-tag">نسخهٔ {release}</small>}
        </div>
      </aside>
      <main>
        <header className="admin-topbar">
          <button
            className="mobile-menu"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="باز کردن منو"
          >
            <Icon name="menu" size={18} />
          </button>
          <div className="topbar-title">
            <span>مدیریت</span>
            <b>{pageTitles[page]}</b>
          </div>
          {(page === 'dashboard' || page === 'reports') && (
            <button
              className="topbar-export"
              onClick={() => void downloadFile(exportPath, exportFile).catch((error: Error) => console.error(error))}
            >
              خروجی{exportLabel && <span> {exportLabel}</span>}
            </button>
          )}
          {invoiceAccess.canCreate && page !== 'products' && page !== 'inventory' && page !== 'invoices' && (
            <button className="topbar-new-invoice" onClick={() => navigate('invoices')}>
              ＋ فاکتور جدید
            </button>
          )}
          <button className="global-search" onClick={() => setPaletteOpen(true)}>
            <Icon name="search" size={15} /> <span>جست‌وجوی سریع</span>
            <kbd>Ctrl K</kbd>
          </button>
          <button className="theme-button" onClick={() => setDark(!dark)} aria-label="تغییر پوسته">
            <Icon name={dark ? 'sun' : 'moon'} size={17} />
          </button>
          <div className="notification-menu">
            <button className="notification" type="button" aria-label="اعلان‌ها" title="اعلان‌ها" aria-expanded={notificationOpen} onClick={() => setNotificationOpen((open) => !open)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
              </svg>
              {notificationItems.length > 0 && <i />}
            </button>
            {notificationOpen && (
              <div className="notification-popover" role="dialog" aria-label="اعلان‌ها">
                <div className="notification-popover-head">
                  <b>اعلان‌ها</b>
                  <small>{notificationItems.length ? `${notificationItems.length} خطای اخیر` : 'وضعیت سیستم'}</small>
                </div>
                {(() => {
                  const todayStr = new Date().toDateString();
                  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
                  const tomorrowStr = tomorrow.toDateString();
                  const todayStart = new Date(); todayStart.setHours(0,0,0,0);
                  const overdue = dueChecks.filter((c) => new Date(c.dueDate) < todayStart);
                  const today = dueChecks.filter((c) => new Date(c.dueDate).toDateString() === todayStr);
                  const tomorrowChecks = dueChecks.filter((c) => new Date(c.dueDate).toDateString() === tomorrowStr);
                  const fmt = (v: string) => new Intl.NumberFormat('fa-IR').format(Number(v));
                  const groups = [
                    { label: 'معوق', items: overdue, tone: 'danger' },
                    { label: 'امروز', items: today, tone: 'danger' },
                    { label: 'فردا (۱ روز مانده)', items: tomorrowChecks, tone: 'warn' },
                  ];
                  return groups.map((g) => g.items.length > 0 ? (
                    <div key={g.label} className="notif-check-group">
                      <small className={`notif-check-group-title ${g.tone}`}>{g.label} · {g.items.length} چک</small>
                      {g.items.map((check) => (
                        <div className="notification-item check-notification" key={check.id}>
                          <span className="notification-item-icon">چک</span>
                          <span><b>فاکتور {check.invoice.number} · {fmt(check.amount)} ریال</b><small>{check.invoice.customerName ?? 'مشتری'} {check.bank ? `· ${check.bank}` : ''} {check.checkNumber ? `· ${check.checkNumber}` : ''}</small></span>
                          <div className="notif-check-actions">
                            {(check.customerMobile || check.invoice.customerMobile) && (
                              <a className="row-action" href={`tel:${check.customerMobile ?? check.invoice.customerMobile}`}>تماس</a>
                            )}
                            <button className="row-action" onClick={() => { setNotificationOpen(false); navigate('invoices', check.invoice.id ? { invoice: check.invoice.id } : undefined); }}>فاکتور</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null);
                })()}
                {notificationItems.length ? notificationItems.map((item) => (
                  <button className="notification-item" key={item.id} onClick={() => navigate('messaging')}>
                    <span className="notification-item-icon">!</span>
                    <span><b>ارسال اعلان ناموفق</b><small>{item.failedReason}</small></span>
                  </button>
                )) : !dueChecks.length && <p className="notification-empty">اعلان جدیدی وجود ندارد.</p>}
                <button className="notification-all" onClick={() => navigate('messaging')}>مشاهده صف و خطاهای پیام‌رسانی</button>
              </div>
            )}
          </div>
          <div className="user-chip">
            <span className="avatar">{(displayName || 'ک').slice(0, 1)}</span>
            <span>
              <b>{displayName || APP_NAME}</b>
              <small>
                {role === 'super_admin' ? 'مدیر کل' : role === 'manager' ? 'مدیر' : 'کاربر پنل'}
              </small>
            </span>
          </div>
          <button
            className="logout"
            onClick={() => {
              void api('/auth/logout', { method: 'POST' }).finally(() => {
                localStorage.removeItem('salimvand.accessToken');
                setAuthenticated(false);
              });
            }}
          >
            خروج
          </button>
        </header>
        <PageErrorBoundary>
          {page === 'dashboard' ? (
            <DashboardPage {...dashboardAccess} onNavigate={navigate} />
          ) : page === 'ai-copilot' ? (
            <AiCopilotPage canManage={role === 'manager' || role === 'super_admin'} />
          ) : page === 'analytics' ? (
            <AnalyticsPage />
          ) : page === 'products' || page === 'inventory' ? (
            // ONE unified list: both old routes render the same page.
            <ProductsPage role={role} initialMode={page === 'inventory' ? 'inventory' : 'catalog'} />
          ) : page === 'stocktake' ? (
            <StocktakePage canManagePurchase={role === 'manager' || role === 'super_admin' || role === 'accountant'} />
          ) : page === 'wholesale' ? (
            <WholesalePage canManagePartners={role === 'manager' || role === 'super_admin'} />
          ) : page === 'invoices' ? (
            <InvoicesPage {...invoiceAccess} />
          ) : page === 'content-studio' ? (
            <Suspense fallback={<p role="status">در حال بارگذاری استودیوی محتوا…</p>}>
              <ContentStudioPage />
            </Suspense>
          ) : page === 'media' ? (
            <MediaPage />
          ) : page === 'labels' ? (
            <LabelsPage />
          ) : page === 'reports' ? (
            <ReportsPage onNavigate={navigate} />
          ) : page === 'capital-history' ? (
            <CapitalHistoryPage />
          ) : page === 'accounting' ? (
            <AccountingPage />
          ) : page === 'campaigns' ? (
            <CampaignsPage />
          ) : page === 'cashbox' ? (
            <CashboxPage />
          ) : page === 'settings' ? (
            <SettingsPage />
          ) : page === 'messaging' ? (
            <MessagingPage />
          ) : page === 'users' ? (
            <UsersPage />
          ) : page === 'audit' ? (
            <AuditLogsPage />
          ) : page === 'customers' ? (
            <CustomersPage {...customerAccess} />
          ) : page === 'suppliers' ? (
            <SuppliersPage canManage={role === 'manager' || role === 'super_admin'} />
          ) : page === 'purchases' ? (
            <PurchasesPage canCreate={role === 'manager' || role === 'super_admin'} />
          ) : (
            <ReferencesPage />
          )}
        </PageErrorBoundary>
      </main>
      {paletteOpen && (
        <AdminPalette
          items={visibleItems}
          onSelect={navigate}
          onClose={() => setPaletteOpen(false)}
        />
      )}
      <nav className="mobile-nav">
        {mobileItems.map((item) => (
          <button
            className={page === item.id ? 'active' : ''}
            key={item.id}
            onClick={() => navigate(item.id)}
          >
            <span className="mobile-nav-icon"><NavIcon name={item.icon} /></span>
            {item.label}
          </button>
        ))}
      </nav>
      {invoiceAccess.canCreate &&
        page !== 'invoices' &&
        page !== 'products' &&
        page !== 'inventory' &&
        page !== 'settings' && (
          <button className="admin-fab" onClick={() => navigate('invoices')}>
            ＋ صدور فاکتور
          </button>
        )}
      <ToastStack />
    </div>
  );
}
installDesignSystemCss();
const rootElement = createRoot(document.getElementById('root')!);
if (window.location.hash === '#design-system') {
  rootElement.render(
    <DesignSystemRoute
      initialTheme={localStorage.getItem('salimvand.theme') === 'dark' ? 'dark' : 'light'}
    />,
  );
} else {
  rootElement.render(<App />);
}
