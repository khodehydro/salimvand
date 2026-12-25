// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { UsersPage } from './UsersPage';

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
}));

vi.mock('../lib/api', () => ({
  api: mocks.api,
}));

const sampleUsers = [
  {
    id: 'u-1',
    name: 'حمید سلیم‌وند',
    username: 'hamid',
    role: 'super_admin',
    mobile: '09121112233',
    isActive: true,
    lastLoginAt: '2026-12-24T10:00:00Z',
  },
  {
    id: 'u-2',
    name: 'رضا احمدی',
    username: 'reza',
    role: 'seller',
    mobile: '09124445566',
    isActive: false,
    lastLoginAt: null,
  },
];

describe('UsersPage harmonized workspace', () => {
  beforeEach(() => {
    mocks.api.mockReset();
    mocks.api.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/users' && (!init || init.method === 'GET')) {
        return { data: sampleUsers };
      }
      if (url === '/users/u-1/activity') {
        return {
          data: {
            user: sampleUsers[0],
            auditLogs: [{ id: 1, action: 'create_invoice', entityType: 'invoice', createdAt: '2026-12-24T10:05:00Z' }],
            transactions: [],
            invoices: [{ id: 'inv-1', number: 'INV-101', total: '3500000', status: 'unpaid', issuedAt: '2026-12-24T10:00:00Z' }],
          },
        };
      }
      if (url === '/users' && init?.method === 'POST') {
        return { data: { id: 'u-3' } };
      }
      return { data: {} };
    });
  });

  afterEach(() => cleanup());

  it('renders unified users workspace, filters users, and opens create/edit/activity/toggle modals', async () => {
    const { container } = render(<UsersPage />);

    await waitFor(() => expect(screen.getByText('حمید سلیم‌وند')).toBeTruthy());

    expect(container.querySelector('section.users-workspace')).toBeTruthy();
    expect(container.querySelector('header.pw-header')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'خلاصهٔ وضعیت کاربران' })).toBeTruthy();
    expect(container.querySelectorAll('aside, main, nav')).toHaveLength(0);

    // Open create modal
    fireEvent.click(screen.getByRole('button', { name: 'کاربر جدید' }));
    expect(screen.getByRole('dialog', { name: 'ایجاد کاربر جدید' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'انصراف' }));

    // Open edit modal for first user and save changes
    const editButtons = screen.getAllByRole('button', { name: 'ویرایش' });
    fireEvent.click(editButtons[0]);
    expect(screen.getByRole('dialog', { name: /ویرایش کاربر/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'انصراف' }));

    // Open activity report modal
    const activityButtons = screen.getAllByRole('button', { name: 'فعالیت' });
    fireEvent.click(activityButtons[0]);
    const activityDialog = await screen.findByRole('dialog', {
      name: 'گزارش فعالیت حمید سلیم‌وند',
    });
    expect(activityDialog).toBeTruthy();
    await waitFor(() => expect(within(activityDialog).getByText(/INV-۱۰۱/)).toBeTruthy());
    const closeButtons = within(activityDialog).getAllByRole('button', { name: 'بستن' });
    fireEvent.click(closeButtons[closeButtons.length - 1]);

    // Filter inactive users via KPI card and verify toggle confirmation modal
    fireEvent.click(screen.getByRole('button', { name: /حساب‌های غیرفعال/ }));
    expect(screen.queryByText('حمید سلیم‌وند')).toBeNull();
    expect(screen.getByText('رضا احمدی')).toBeTruthy();

    // Open toggle status confirmation modal for inactive user
    fireEvent.click(screen.getByRole('button', { name: 'فعال' }));
    expect(screen.getByRole('dialog', { name: 'تغییر وضعیت حساب رضا احمدی' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'انصراف' }));
  });

  it('keeps users-workspace.css strictly token-clean with zero raw hex colors', () => {
    const css = fs.readFileSync(path.resolve(__dirname, './users-workspace.css'), 'utf8');
    expect(css.match(/#[0-9a-fA-F]{3,8}\b/g)).toBeNull();
  });
});
