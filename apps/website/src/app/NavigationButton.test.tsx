// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { baladDirectionsUrl } from '@salimvand/shared';
import { NavigationButton } from './NavigationButton';

afterEach(cleanup);

describe('NavigationButton (mobile quick-navigation bar)', () => {
  it('renders nothing until store coordinates are configured', () => {
    const { container } = render(<NavigationButton lat={null} lng={46.0856} />);
    expect(container.firstChild).toBeNull();
    const { container: both } = render(<NavigationButton lat={null} lng={null} />);
    expect(both.firstChild).toBeNull();
  });

  it('shares the quick-call bar structure: icon badge + two-line text, Balad directions href', () => {
    render(<NavigationButton lat={36.968} lng={46.0856} />);
    const link = screen.getByRole('link', { name: /مسیریابی سریع/ });
    expect(link.className).toContain('mobile-quick-nav');
    expect(link.getAttribute('href')).toBe(baladDirectionsUrl(36.968, 46.0856));
    expect(link.getAttribute('target')).toBe('_blank');

    // Same icon-badge + text structure as the quick-call bar so the two
    // floating buttons align as one uniform stack (styles.css paints the
    // badge; the markup contract is pinned here).
    const badge = link.querySelector('.mobile-bar-icon');
    expect(badge).not.toBeNull();
    expect(badge?.querySelector('svg.ui-icon')).not.toBeNull();
    const text = link.querySelector('.mobile-bar-text');
    expect(text?.textContent).toContain('مسیریابی سریع');
    expect(text?.querySelector('small')?.textContent).toContain('مسیر تا فروشگاه');
  });
});
