// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { baladDirectionsUrl } from '@salimvand/shared';
import { MobileBottomNav } from './MobileBottomNav';

afterEach(cleanup);

describe('MobileBottomNav (mobile/tablet app-like bottom navigation)', () => {
  it('renders exactly three white-on-brand items: home, call, directions', () => {
    render(<MobileBottomNav callHref="tel:+989123456789" lat={36.968} lng={46.0856} />);
    const nav = screen.getByRole('navigation', { name: 'ناوبری موبایل' });
    expect(nav.className).toContain('mobile-bottom-nav');

    const home = screen.getByRole('link', { name: /خانه/ });
    expect(home.getAttribute('href')).toBe('/');
    expect(home.querySelector('svg.ui-icon')).not.toBeNull();

    // The old floating quick-call / quick-navigation bars are gone: the
    // call action is now the middle nav item dialing the tel: link.
    const call = screen.getByRole('link', { name: /تماس/ });
    expect(call.getAttribute('href')).toBe('tel:+989123456789');
    expect(call.className).toContain('mobile-bottom-nav-item');
    expect(call.className).not.toContain('mobile-contact-bar');

    const directions = screen.getByRole('link', { name: /مسیریابی/ });
    expect(directions.getAttribute('href')).toBe(baladDirectionsUrl(36.968, 46.0856));
    expect(directions.getAttribute('target')).toBe('_blank');
    expect(directions.getAttribute('rel')).toContain('noopener');

    expect(nav.querySelectorAll('a')).toHaveLength(3);
  });

  it('falls back to the location landing page when no coordinates are configured', () => {
    render(<MobileBottomNav callHref="#contact" lat={null} lng={null} />);
    const directions = screen.getByRole('link', { name: /مسیریابی/ });
    expect(directions.getAttribute('href')).toBe('/location/miandoab');
    expect(directions.getAttribute('target')).toBeNull();
  });

  it('marks the home item active only when requested', () => {
    render(<MobileBottomNav callHref="tel:+1" lat={null} lng={null} active="home" />);
    const home = screen.getByRole('link', { name: /خانه/ });
    expect(home.className).toContain('is-active');
    expect(home.getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: /تماس/ }).className).not.toContain('is-active');
  });
});
