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
        ]}
      />,
    );

    const link = screen.getByRole('link', { name: 'ایران خودرو · پژو ۲۰۶، سایپا · پراید' });
    expect(link.getAttribute('href')).toBe('/?vehicleModelIds=m1,m2#catalog');
    // No name under the logo: the link carries no visible text at all.
    expect(link.textContent?.trim()).toBe('');
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toBe('/uploads/site/vehicle-logo-a1b2c3d4.webp');
    expect(img?.getAttribute('alt')).toBe('');
  });

  it('renders nothing when no logos are configured', () => {
    const { container } = render(<VehicleStoryLogos items={[]} />);
    expect(container.querySelector('.vehicle-stories')).toBeNull();
  });
});
