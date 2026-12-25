// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SettingsPage } from './SettingsPage';

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  applyStoreFavicon: vi.fn(),
}));

vi.mock('../lib/api', () => ({
  api: mocks.api,
}));

vi.mock('../lib/favicon', () => ({
  applyStoreFavicon: mocks.applyStoreFavicon,
}));

vi.mock('../components/MediaPicker', () => ({
  MediaPicker: () => null,
}));

vi.mock('../components/MediaImage', () => ({
  MediaImage: ({ alt }: { alt: string }) => <img alt={alt} src="/uploads/test.webp" />,
}));

vi.mock('../components/StoreSliderEditor', () => ({
  StoreSliderEditor: () => <div data-testid="slider-editor">StoreSliderEditor</div>,
}));

vi.mock('../components/MiniAppSettingsEditor', () => ({
  MiniAppSettingsEditor: () => <div data-testid="miniapp-editor">MiniAppSettingsEditor</div>,
}));

describe('SettingsPage harmonized workspace', () => {
  beforeEach(() => {
    mocks.api.mockReset();
    mocks.applyStoreFavicon.mockReset();
    mocks.api.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/settings' && !init) {
        return {
          data: {
            'store.profile': {
              name: 'فروشگاه سلیم‌وند',
              phones: '09121112233',
              address: 'میاندوآب',
              open: '09:00',
              close: '20:00',
              navLat: '36.9692',
              navLng: '46.1027',
            },
            'store.pricing': { showPrices: false },
            'sms.templates': { invoice: 'سلام {customer_name}', autoSend: true },
            'inventory.default_min_stock': 3,
            'backup.schedule': { enabled: true },
          },
        };
      }
      if (url === '/settings' && init?.method === 'PUT') return { data: { ok: true } };
      if (url === '/notifications/health') {
        return {
          data: {
            channels: {
              sms: { configured: true, provider: 'sms.ir' },
              telegram: { configured: true, provider: 'telegram-bot' },
              bale: { configured: false, provider: 'bale-bot' },
            },
            queue: { waiting: 1, active: 0, completed: 12, failed: 0 },
          },
        };
      }
      if (url === '/settings/backup/status') {
        return {
          data: {
            status: 'success',
            createdAt: '2026-12-24T08:00:00Z',
            file: 'backup-2026-12-24.tar.gz.gpg',
            encrypted: true,
          },
        };
      }
      if (url === '/settings/backup/jobs') return { data: [] };
      if (url === '/notifications/failed') return { data: [] };
      if (url === '/settings/github-backup') {
        return {
          data: {
            enabled: true,
            repo: 'khodehydro/salimvand-backup',
            branch: 'main',
            intervalMinutes: 30,
            pathPrefix: 'backups',
            includeImages: true,
            hasToken: true,
            tokenMasked: 'ghp_****1234',
          },
        };
      }
      if (url === '/settings/github-backup/jobs') return { data: [] };
      if (url === '/settings/github-backup/status') {
        return {
          data: {
            enabled: true,
            intervalMinutes: 30,
            schedulerAlive: true,
            schedulerOwnedHere: true,
            tickCount: 42,
            lastTickAt: '2026-12-24T10:00:00Z',
          },
        };
      }
      return { data: {} };
    });
  });

  afterEach(() => cleanup());

  it('renders the sidebar sections, shows one section at a time and saves settings', async () => {
    const { container } = render(<SettingsPage />);

    await waitFor(() => expect(screen.getByDisplayValue('فروشگاه سلیم‌وند')).toBeTruthy());

    expect(container.querySelector('section.settings-workspace')).toBeTruthy();
    expect(container.querySelector('header.pw-header')).toBeTruthy();
    expect(container.querySelector('aside.sw-sidebar nav.sw-nav')).toBeTruthy();
    expect(container.querySelector('.pw-kpis')).toBeNull();

    // Default section is the store identity; the slider belongs to «تصاویر و اسلایدر».
    expect(screen.getByRole('button', { name: 'هویت فروشگاه' }).getAttribute('aria-current')).toBe('true');
    expect(screen.queryByTestId('slider-editor')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'تصاویر و اسلایدر' }));
    expect(screen.getByTestId('slider-editor')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'نقشه و مسیریابی' }));
    expect(screen.getByText('منبع نقشهٔ سایت و پیش‌نمایش زنده')).toBeTruthy();
    expect(screen.queryByTestId('slider-editor')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'پیام‌رسانی' }));
    expect(screen.getByTestId('miniapp-editor')).toBeTruthy();
    expect(screen.getByText('قالب پیامک فاکتور')).toBeTruthy();
    expect(screen.getByText('ارسال پیام آزمایشی')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'انبار و پشتیبان' }));
    expect(screen.getByText('انبار و پشتیبان‌گیری سرور')).toBeTruthy();
    expect(screen.getByText('پشتیبان‌گیری خودکار محصولات به GitHub (private)')).toBeTruthy();

    // Save settings from header submit button
    fireEvent.click(screen.getAllByRole('button', { name: 'ذخیره تنظیمات' })[0]);
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith('/settings', expect.objectContaining({ method: 'PUT' })),
    );
  });

  it('keeps settings-workspace.css strictly token-clean with zero raw hex colors', () => {
    const css = fs.readFileSync(path.resolve(__dirname, './settings-workspace.css'), 'utf8');
    expect(css.match(/#[0-9a-fA-F]{3,8}\b/g)).toBeNull();
  });
});
