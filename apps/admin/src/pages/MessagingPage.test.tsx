// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessagingPage } from './MessagingPage';

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
}));

vi.mock('../lib/api', () => ({
  api: mocks.api,
}));

describe('MessagingPage harmonized workspace', () => {
  beforeEach(() => {
    mocks.api.mockReset();
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/settings') {
        return {
          data: {
            'integrations.messaging': {
              sms: { apiKey: '****1234', lineNumber: '30005157000000' },
              telegram: { chatId: '-100123', adminUsername: 'salimvandiradmin2' },
              bale: {},
            },
          },
        };
      }
      if (path.startsWith('/notifications/sms/logs')) {
        return {
          data: [
            {
              id: 's1',
              mobile: '09121112233',
              template: 'invoice',
              status: 'sent',
              provider: 'sms.ir',
              error: null,
              createdAt: '2026-12-24T09:00:00Z',
            },
          ],
        };
      }
      if (path.startsWith('/notifications/telegram/logs')) {
        return {
          data: [
            {
              id: 'ch1',
              channel: 'telegram',
              status: 'sent',
              preview: 'محصول جدید',
              error: null,
              createdAt: '2026-12-24T09:10:00Z',
            },
          ],
        };
      }
      if (path === '/notifications/failed') {
        return {
          data: [
            {
              id: 'f1',
              name: 'sms-send',
              type: 'sms',
              mobile: '09120001111',
              failedReason: 'timeout',
              attemptsMade: 2,
            },
          ],
        };
      }
      if (path === '/notifications/health') {
        return {
          data: {
            channels: {
              sms: { configured: true, provider: 'sms.ir' },
              telegram: { configured: true, provider: 'bot' },
              bale: { configured: false, provider: null },
            },
            queue: { waiting: 0, failed: 1 },
          },
        };
      }
      if (path === '/notifications/failed/f1/retry') return { data: { ok: true } };
      return { data: {} };
    });
  });

  afterEach(() => cleanup());

  it('uses dedicated messaging-workspace (never products-page), renders 5 tabs, and retries failed queue items', async () => {
    const { container } = render(<MessagingPage />);

    await waitFor(() => expect(screen.getAllByText('پیکربندی شده').length).toBeGreaterThanOrEqual(2));

    expect(container.querySelector('section.messaging-workspace')).toBeTruthy();
    expect(container.querySelector('.products-page')).toBeNull();
    expect(container.querySelector('header.pw-header')).toBeTruthy();
    expect(container.querySelectorAll('.pw-nav-tab')).toHaveLength(5);

    // Switch to SMS logs tab
    fireEvent.click(screen.getByRole('tab', { name: /پیامک‌ها/ }));
    expect(screen.getByText('invoice')).toBeTruthy();

    // Switch to Failed queue tab and retry
    fireEvent.click(screen.getByRole('tab', { name: /صف و خطاها/ }));
    expect(screen.getByText('timeout')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'تلاش مجدد' }));
    await waitFor(() =>
      expect(mocks.api).toHaveBeenCalledWith(
        '/notifications/failed/f1/retry',
        expect.objectContaining({ method: 'POST' }),
      ),
    );
  });
});
