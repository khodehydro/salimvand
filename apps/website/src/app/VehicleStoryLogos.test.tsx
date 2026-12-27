// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { VehicleStoryLogos } from './VehicleStoryLogos';

afterEach(cleanup);

describe('VehicleStoryLogos (mobile story row)', () => {
  it('renders link-only circular logos without visible captions', () => {
    const { container } = render(
      <VehicleStoryLogos
        items={[
          {
            src: '/uploads/site/vehicle-logo-a1b2c3d4.webp',
            href: '/?vehicleModelIds=m1,m2#catalog',
            label: 'ایران خودرو · پژو ۲۰۶، سایپا · پراید',
          },
          {
            src: '/uploads/site/vehicle-logo-b2c3d4e5.webp',
            href: '/?vehicleModelIds=m3#catalog',
            label: 'سایپا · تیبا',
            active: true,
          },
        ]}
      />,
    );

    const link = screen.getByRole('link', { name: 'ایران خودرو · پژو ۲۰۶، سایپا · پراید' });
    expect(link.getAttribute('href')).toBe('/?vehicleModelIds=m1,m2#catalog');
    // No name under the logo: the link carries no visible text at all.
    expect(link.textContent?.trim()).toBe('');
    // The gradient ring class is only on the selected logo.
    expect(link.classList.contains('is-active')).toBe(false);
    expect(link.getAttribute('aria-current')).toBeNull();
    const activeLink = screen.getByRole('link', { name: 'سایپا · تیبا' });
    expect(activeLink.classList.contains('is-active')).toBe(true);
    expect(activeLink.getAttribute('aria-current')).toBe('true');

    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toBe('/uploads/site/vehicle-logo-a1b2c3d4.webp');
    expect(img?.getAttribute('alt')).toBe('');
  });

  it('renders nothing when no logos are configured', () => {
    const { container } = render(<VehicleStoryLogos items={[]} />);
    expect(container.querySelector('.vehicle-stories')).toBeNull();
  });
});
