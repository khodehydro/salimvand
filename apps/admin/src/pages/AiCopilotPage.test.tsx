import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AiCopilotPage } from './AiCopilotPage';

vi.mock('../lib/api', () => ({
  api: vi.fn().mockResolvedValue({ ok: true, data: {} }),
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe('AiCopilotPage', () => {
  it('renders all four tabs and assistant welcome without any emoji characters', () => {
    const html = renderToStaticMarkup(<AiCopilotPage canManage={true} />);
    expect(html).toContain('دستیار هوشمند پنل و سئوی خودکار');
    expect(html).toContain('ورود صوتی و متنی محصول');
    expect(html).toContain('تحلیل هوشمند انبار');
    expect(html).toContain('اتوماسیون سئو و هوش مصنوعی');
    // Zero emoji verification
    expect(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html)).toBe(false);
  });
});
