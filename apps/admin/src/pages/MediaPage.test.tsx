// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MediaPage } from './MediaPage';
import { api } from '../lib/api';

vi.mock('../lib/api', () => {
  const fn = vi.fn();
  return { api: fn, default: fn };
});

const apiMock = vi.mocked(api);

const products = [
  { id: 'prod-1', name: 'لنت جلو پژو ۲۰۶', code: 'P-1001' },
  { id: 'prod-2', name: 'دیسک ترمز پراید', code: 'P-1002' },
];

const initialMedia = [
  {
    id: 'img-1',
    path: '/uploads/products/img-1/large.webp',
    alt: 'لنت جلو اصلی',
    isPrimary: true,
    kind: 'product',
    product: { id: 'prod-1', name: 'لنت جلو پژو ۲۰۶', slug: 'pad-206' },
  },
  {
    id: 'img-2',
    path: '/uploads/products/img-2/large.webp',
    alt: 'نمای نزدیک لنت',
    isPrimary: false,
    kind: 'product',
    product: { id: 'prod-1', name: 'لنت جلو پژو ۲۰۶', slug: 'pad-206' },
  },
  {
    id: 'site:logo-1.png',
    path: '/uploads/site/logo-1.png',
    alt: null,
    isPrimary: false,
    kind: 'site',
    label: 'لوگوی سایت',
    product: null,
  },
];

function routeDefaultApi() {
  apiMock.mockImplementation(async (path: string, options?: RequestInit) => {
    if (path === '/settings') return { ok: true, data: { 'store.profile': { logoUrl: '/uploads/site/logo-1.png' } } };
    if (path === '/media' && (!options || !options.method)) return { ok: true, data: [...initialMedia] };
    if (path === '/products') return { ok: true, data: [...products] };
    return { ok: true, data: {} };
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  routeDefaultApi();
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});

afterEach(() => cleanup());

describe('MediaPage unified workspace («رسانه‌ها»)', () => {
  it('renders unified header, KPI strip, tabs, filters, grid/list switcher, and opens preview modal', async () => {
    render(<MediaPage />);

    expect(await screen.findByRole('heading', { level: 1, name: 'کتابخانهٔ رسانه' })).toBeTruthy();
    expect(await screen.findByText('۳ تصویر')).toBeTruthy();
    expect(screen.getByText('لوگوی سایت')).toBeTruthy();
    expect(screen.getByText('لنت جلو اصلی')).toBeTruthy();

    // Switch to site-only tab
    fireEvent.click(screen.getByRole('tab', { name: /رسانه‌های سایت/ }));
    expect(screen.queryByText('لنت جلو اصلی')).toBeNull();
    expect(screen.getByText('لوگوی سایت')).toBeTruthy();

    // Switch back to all and toggle list view
    fireEvent.click(screen.getByRole('tab', { name: /همهٔ رسانه‌ها/ }));
    fireEvent.click(screen.getByRole('tab', { name: 'فهرستی' }));
    expect(screen.getByRole('table')).toBeTruthy();

    // Open image lightbox preview from list row
    fireEvent.click(screen.getAllByRole('button', { name: 'پیش‌نمایش' })[0]);
    expect(await screen.findByRole('dialog', { name: /پیش‌نمایش/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'بستن پیش‌نمایش' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /پیش‌نمایش/ })).toBeNull());
  });

  it('supports HTTPS URL attachment, making primary, copying link, and deleting media', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      render(<MediaPage />);
      await screen.findByText('لنت جلو اصلی');

      // Choose product & attach via HTTPS URL
      fireEvent.change(screen.getByDisplayValue('انتخاب محصول…'), { target: { value: 'prod-1' } });
      fireEvent.change(screen.getByPlaceholderText('https://example.com/image.webp'), {
        target: { value: 'https://cdn.example.com/pad.webp' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'اتصال تصویر از نشانی' }));
      await waitFor(() =>
        expect(apiMock).toHaveBeenCalledWith('/media/products/prod-1/url', {
          method: 'POST',
          body: JSON.stringify({ url: 'https://cdn.example.com/pad.webp', alt: '' }),
        }),
      );
      expect(await screen.findByText('تصویر به محصول متصل شد.')).toBeTruthy();

      // Make img-2 primary
      fireEvent.click(screen.getByRole('button', { name: 'انتخاب به‌عنوان اصلی' }));
      await waitFor(() =>
        expect(apiMock).toHaveBeenCalledWith('/media/products/prod-1/img-2/primary', {
          method: 'PATCH',
        }),
      );

      // Copy link
      fireEvent.click(screen.getAllByRole('button', { name: 'کپی لینک' })[0]);
      expect(navigator.clipboard.writeText).toHaveBeenCalled();

      // Delete site asset
      const deleteButtons = screen.getAllByRole('button', { name: 'حذف' });
      fireEvent.click(deleteButtons[deleteButtons.length - 1]);
      await waitFor(() =>
        expect(apiMock).toHaveBeenCalledWith('/media/site/logo-1.png', { method: 'DELETE' }),
      );
    } finally {
      confirmSpy.mockRestore();
    }
  });

  it('keeps shared .pw-* workspace rules wired for both Media and Content Studio without legacy collisions', () => {
    const pwCss = readFileSync(resolve(__dirname, '../products-workspace.css'), 'utf-8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    );
    const mwCss = readFileSync(resolve(__dirname, '../media-workspace.css'), 'utf-8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    );

    // Every block targeting .suppliers-workspace must also cover .media-workspace and .content-studio-workspace
    const blocks = pwCss.split('}');
    for (const block of blocks.slice(0, -1)) {
      if (block.includes('.suppliers-workspace')) {
        expect(block).toContain('.media-workspace');
        expect(block).toContain('.content-studio-workspace');
      }
    }

    // Media workspace must guard section container & notices at higher specificity than global styles.css
    expect(mwCss).toContain('.admin section.media-workspace');
    expect(mwCss).toContain('.admin .media-workspace .notice.is-danger');
    expect(mwCss).toContain('.admin .media-workspace .pw-nav-tab.is-active');
    expect(mwCss).toContain('.mws-media-card');

    // Brace & paren balance
    expect(pwCss.split('{').length - 1).toBe(pwCss.split('}').length - 1);
    expect(mwCss.split('{').length - 1).toBe(mwCss.split('}').length - 1);
  });
});
