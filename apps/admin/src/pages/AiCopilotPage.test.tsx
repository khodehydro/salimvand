import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AiCopilotPage } from './AiCopilotPage';

vi.mock('../lib/api', () => ({
  api: vi.fn().mockResolvedValue({ ok: true, data: {} }),
}));

describe('AiCopilotPage', () => {
  it('renders the assistant chat shell with a welcome answer and no emoji or text glyph icons', () => {
    const html = renderToStaticMarkup(<AiCopilotPage canManage={true} />);
    expect(html).toContain('دستیار هوشمند پنل و سئوی خودکار');
    expect(html).toContain('گفت‌وگو با دستیار مدیریت فروشگاه');
    expect(html).toContain('سلام! من دستیار هوشمند فروشگاه سلیم‌وند هستم');
    expect(html).toContain('np-page');
    expect(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html)).toBe(false);
  });

  it('never calls toLocaleString on missing API numbers (renders without throwing)', () => {
    expect(() => renderToStaticMarkup(<AiCopilotPage canManage={false} />)).not.toThrow();
  });
});
