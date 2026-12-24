// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { LabelsPage } from './LabelsPage';
import { ean13FromSku } from '../lib/labels';

let mockApi = vi.fn();

vi.mock('../lib/api', () => ({
  api: (...args: unknown[]) => mockApi(...(args as [string])),
  downloadFile: vi.fn(),
}));

const sampleItems = [
  {
    id: 'inv-1',
    productId: 'prod-1',
    barcode: ean13FromSku('BRK-001'),
    name: 'لنت ترمز جلو پژو ۲۰۶',
    sku: 'BRK-001',
    brand: 'بوش',
    category: 'ترمز',
    vehicles: '۲۰۶ تیپ ۵',
    quantity: 12,
  },
  {
    id: 'inv-2',
    productId: 'prod-2',
    barcode: '',
    name: 'فیلتر روغن تویوتا',
    sku: 'FLT-002',
    brand: 'دنسو',
    category: 'مصرفی',
    vehicles: 'کمری',
    quantity: 4,
  },
];

const sampleLocations = [
  {
    id: 'wh-1',
    name: 'انبار اصلی',
    code: 'WH-1',
    type: 'warehouse',
    children: [
      {
        id: 'sh-1',
        name: 'قفسه A-01',
        code: '1.1',
        type: 'shelf',
        children: [
          { id: 'bk-1', name: 'سبد ۱', code: 'B-01', type: 'basket', _count: { items: 0, basketItems: 3 } },
          { id: 'bk-2', name: 'سبد ۲', code: 'B-02', type: 'basket', _count: { items: 0, basketItems: 1 } },
        ],
        _count: { items: 5 },
      },
      {
        id: 'sh-2',
        name: 'قفسه B-02',
        code: '2.1',
        type: 'shelf',
        children: [],
        _count: { items: 2 },
      },
    ],
  },
  // Flat duplicates returned by API — must be deduplicated cleanly.
  { id: 'sh-1', name: 'قفسه A-01', code: '1.1', type: 'shelf', _count: { items: 5 } },
  { id: 'bk-1', name: 'سبد ۱', code: 'B-01', type: 'basket', _count: { items: 0, basketItems: 3 } },
];

function defaultApi(path: string) {
  if (path === '/settings') {
    return Promise.resolve({
      data: { 'store.profile': { name: 'فروشگاه سلیم‌وند', logoUrl: '/uploads/site/logo.webp' } },
    });
  }
  if (path === '/inventory/labels') return Promise.resolve({ data: sampleItems });
  if (path === '/locations') return Promise.resolve({ data: sampleLocations });
  return Promise.reject(new Error(`Unexpected api path: ${path}`));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = '';
  localStorage.clear();
});

describe('LabelsPage unified workspace («برچسب محصولات»)', () => {
  it('renders unified workspace layout matching Products & Invoices with zero aside/main/nav collisions', async () => {
    mockApi = vi.fn((path: string) => defaultApi(path));
    window.location.hash = '#/labels';
    const { container } = render(<LabelsPage />);

    expect(await screen.findByDisplayValue('لنت ترمز جلو پژو ۲۰۶')).toBeTruthy();

    // Unified workspace structure matching «محصولات و انبار» & «فروش و فاکتورها»
    expect(container.querySelector('section.labels-workspace')).toBeTruthy();
    expect(container.querySelector('header.pw-header')).toBeTruthy();
    expect(container.querySelectorAll('.pw-kpis .pw-kpi')).toHaveLength(4);
    expect(container.querySelectorAll('.pw-nav-tab')).toHaveLength(3);

    // Regression guard: NEVER use <aside>, nested <main>, or <nav> inside .admin section!
    // Previously <aside className="lbl-side"> matched `.admin aside` (width:222px dark navy,
    // and display:none on mobile!).
    expect(container.querySelector('aside')).toBeNull();
    expect(container.querySelector('main')).toBeNull();
    expect(container.querySelector('nav')).toBeNull();

    // Store logo emblem loaded from /settings
    const emblemImg = container.querySelector('.pw-header-emblem img') as HTMLImageElement | null;
    expect(emblemImg?.getAttribute('src')).toBe('/uploads/site/logo.webp');

    // Default 40x60 product label renders in live preview
    expect(container.querySelector('.lbl-zoom .lb.s-40x60')).toBeTruthy();
  });

  it('loads deep-linked product or inventory item from hash query params', async () => {
    mockApi = vi.fn((path: string) => defaultApi(path));
    window.location.hash = '#/labels?product=prod-2';
    render(<LabelsPage />);

    expect(await screen.findByDisplayValue('فیلتر روغن تویوتا')).toBeTruthy();
    expect(screen.getByDisplayValue('FLT-002')).toBeTruthy();
  });

  it('supports editing product fields, invalid barcode warning, auto-generation, and style/size switching', async () => {
    mockApi = vi.fn((path: string) => defaultApi(path));
    window.location.hash = '#/labels';
    const { container } = render(<LabelsPage />);

    expect(await screen.findByDisplayValue('لنت ترمز جلو پژو ۲۰۶')).toBeTruthy();

    // Clear barcode → invalid warning shown, then auto-generate from SKU restores valid EAN-13
    const codeInput = screen.getByLabelText('شمارهٔ بارکد');
    fireEvent.change(codeInput, { target: { value: '123' } });
    expect(screen.getByText(/بارکد EAN-13 نامعتبر است/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /تولید خودکار/ }));
    expect((codeInput as HTMLInputElement).value).toBe(ean13FromSku('BRK-001'));
    expect(screen.getByText(/بارکد EAN-13 معتبر/)).toBeTruthy();

    // Switch size to 50x30 and style to تک‌رنگ (mono)
    fireEvent.click(screen.getByRole('radio', { name: /۵۰×۳۰/ }));
    fireEvent.click(screen.getByRole('radio', { name: /تک‌رنگ/ }));
    expect(container.querySelector('.lbl-zoom .lb.s-50x30.mono')).toBeTruthy();

    // Switch barcode type to Code 128
    fireEvent.click(screen.getByRole('radio', { name: 'Code 128' }));
    expect((codeInput as HTMLInputElement).value).toBe('BRK-001');
    expect(container.querySelector('.lbl-zoom .lb-digits')?.textContent).toBe('BRK-001');

    // Quick count preset updates print count (reflected in header & studio print buttons)
    fireEvent.click(screen.getByRole('button', { name: '۲۴' }));
    expect(screen.getAllByRole('button', { name: /چاپ برگهٔ A4 \(۲۴ برچسب\)/ }).length).toBe(2);

    // Zoom controls update scale
    fireEvent.click(screen.getByRole('button', { name: '۳×' }));
    const zoomEl = container.querySelector('.lbl-zoom') as HTMLElement;
    expect(zoomEl.style.transform).toBe('scale(3)');
  });

  it('opens searchable inventory picker modal and switches selected product', async () => {
    mockApi = vi.fn((path: string) => defaultApi(path));
    window.location.hash = '#/labels';
    render(<LabelsPage />);

    expect(await screen.findByDisplayValue('لنت ترمز جلو پژو ۲۰۶')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'فهرست انبار' }));
    const dialog = await screen.findByRole('dialog', { name: 'انتخاب کالا از انبار' });
    expect(within(dialog).getByText('فیلتر روغن تویوتا')).toBeTruthy();

    fireEvent.change(within(dialog).getByPlaceholderText(/جست‌وجوی نام محصول/), {
      target: { value: 'تویوتا' },
    });
    expect(within(dialog).queryByText('لنت ترمز جلو پژو ۲۰۶')).toBeNull();
    fireEvent.click(within(dialog).getByText('فیلتر روغن تویوتا'));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((screen.getByLabelText('نام محصول روی برچسب') as HTMLInputElement).value).toBe(
      'فیلتر روغن تویوتا',
    );
  });

  it('opens A4 sheet preview modal showing tiled labels and prints via hidden iframe', async () => {
    mockApi = vi.fn((path: string) => defaultApi(path));
    window.location.hash = '#/labels';
    const { container } = render(<LabelsPage />);

    expect(await screen.findByDisplayValue('لنت ترمز جلو پژو ۲۰۶')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'پیش‌نمایش A4' }));
    const dialog = await screen.findByRole('dialog', { name: 'پیش‌نمایش برگهٔ A4' });
    expect(within(dialog).getByLabelText('شمای برگهٔ A4')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: /چاپ \/ ذخیرهٔ PDF/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const printFrame = container.querySelector('iframe.lbl-print-frame') as HTMLIFrameElement;
    expect(printFrame.getAttribute('srcdoc')).toContain('@page{size:A4;margin:8mm}');
    expect(printFrame.getAttribute('srcdoc')).toContain('لنت ترمز جلو پژو ۲۰۶');
  });

  it('switches to shelves and baskets tabs with deduplicated tree, batch selection, and click-to-preview', async () => {
    mockApi = vi.fn((path: string) => defaultApi(path));
    window.location.hash = '#/labels';
    const { container } = render(<LabelsPage />);

    expect(await screen.findByDisplayValue('لنت ترمز جلو پژو ۲۰۶')).toBeTruthy();

    // Switch to Shelves tab (2 deduplicated shelves: قفسه A-01, قفسه B-02)
    const tabs = screen.getAllByRole('tab');
    fireEvent.click(tabs[1]);
    expect(await screen.findByDisplayValue('قفسه A-01')).toBeTruthy();
    expect(screen.getAllByText(/۲ قفسه/).length).toBeGreaterThanOrEqual(1);
    expect(container.querySelector('.lbl-zoom .lb.s-50x30.sl')).toBeTruthy();

    // Clicking «قفسه B-02» name in batch list switches live preview to قفسه B-02
    fireEvent.click(screen.getByRole('button', { name: 'قفسه B-02' }));
    expect((screen.getByLabelText('نام قفسه') as HTMLInputElement).value).toBe('قفسه B-02');

    // Clear selection disables batch print, Select All re-enables it
    fireEvent.click(screen.getByRole('button', { name: 'پاک کردن' }));
    expect(screen.getByRole('button', { name: /چاپ و خروجی PDF قفسه‌ها/ })).toHaveProperty(
      'disabled',
      true,
    );
    fireEvent.click(screen.getByRole('button', { name: 'انتخاب همه' }));
    expect(screen.getByRole('button', { name: /چاپ و خروجی PDF قفسه‌ها \(۲ برچسب\)/ })).toBeTruthy();

    // Switch to Baskets tab (2 deduplicated baskets: سبد ۱, سبد ۲)
    fireEvent.click(tabs[2]);
    expect(await screen.findByDisplayValue('سبد ۱')).toBeTruthy();
    expect(screen.getAllByText(/۲ سبد/).length).toBeGreaterThanOrEqual(1);
    expect((screen.getByLabelText('قفسهٔ سبد') as HTMLInputElement).value).toBe('قفسه قفسه A-01');

    // Single shelf/basket label print works too
    fireEvent.click(screen.getByRole('button', { name: 'چاپ همین برچسب تکی' }));
    const printFrame = container.querySelector('iframe.lbl-print-frame') as HTMLIFrameElement;
    expect(printFrame.getAttribute('srcdoc')).toContain('سبد ۱');
  });

  it('removes broken legacy label CSS hacks from styles.css and keeps .labels-workspace harmonized in products-workspace.css', () => {
    const globalCss = readFileSync('src/styles.css', 'utf8');
    const pwCss = readFileSync('src/products-workspace.css', 'utf8');
    const lblCss = readFileSync('src/labels-workspace.css', 'utf8');

    // Broken legacy rules must stay removed from global styles.css
    expect(globalCss).not.toContain('transform: scale(.78)');
    expect(globalCss).not.toContain('margin-bottom: -70px');
    expect(globalCss).not.toContain('.labels-layout');
    expect(globalCss).not.toContain('.sl-pick-row');

    // Harmonization with Products & Invoices workspaces
    expect(pwCss).toContain('.labels-workspace');
    expect(lblCss).toContain('.admin section.labels-workspace');
    expect(lblCss).toContain('.lbl-studio-grid');
  });
});
