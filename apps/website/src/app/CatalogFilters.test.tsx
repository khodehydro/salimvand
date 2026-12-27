// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CatalogFilters } from './CatalogFilters';

const { push } = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));

beforeEach(() => {
  push.mockClear();
});
afterEach(cleanup);

const filters = {
  categories: [{ id: 'c1', name: 'داخلی' }],
  vehicles: [
    {
      id: 'make-1',
      name: 'ایران خودرو',
      models: [{ id: 'v1', name: 'سمند' }],
    },
  ],
};

const forms = (container: HTMLElement) => container.querySelectorAll('form.catalog-filters');

describe('CatalogFilters (duplicated search box regression)', () => {
  it('renders one bar and navigates with the typed query on submit', () => {
    const { container } = render(<CatalogFilters filters={filters} params={{}} />);
    expect(forms(container)).toHaveLength(1);
    expect(screen.queryByText(/پاک کردن فیلترها/)).toBeNull();

    fireEvent.change(screen.getByPlaceholderText('نام قطعه یا شماره فنی...'), {
      target: { value: 'دنا بیرونی' },
    });
    fireEvent.submit(container.querySelector('form.catalog-filters')!);

    const url = new URL(push.mock.calls[0][0], 'https://shop.test');
    expect(url.pathname).toBe('/');
    expect(url.searchParams.get('q')).toBe('دنا بیرونی');
    expect(forms(container)).toHaveLength(1);
  });

  it('updates in place after a soft navigation — still exactly one bar', () => {
    const { container, rerender } = render(<CatalogFilters filters={filters} params={{}} />);
    const input = screen.getByPlaceholderText('نام قطعه یا شماره فنی...');
    fireEvent.change(input, { target: { value: 'دنا بیرونی' } });

    // Simulate the router landing with the searched URL (same mount, new
    // params — the page no longer remounts via key). The old bug painted
    // the previous bar next to this one at exactly this moment.
    rerender(
      <CatalogFilters
        filters={filters}
        params={{ q: 'دنا بیرونی', categoryId: 'c1', vehicleModelId: 'v1', inStock: 'true' }}
      />,
    );
    expect(forms(container)).toHaveLength(1);
    expect((screen.getByPlaceholderText('نام قطعه یا شماره فنی...') as HTMLInputElement).value).toBe(
      'دنا بیرونی',
    );
    expect(screen.getByText(/پاک کردن فیلترها/)).toBeTruthy();

    // Clearing returns to the unfiltered bar — again, a single instance.
    rerender(<CatalogFilters filters={filters} params={{}} />);
    expect(forms(container)).toHaveLength(1);
    expect((screen.getByPlaceholderText('نام قطعه یا شماره فنی...') as HTMLInputElement).value).toBe('');
    expect(screen.queryByText(/پاک کردن فیلترها/)).toBeNull();
  });

  it('auto-applies selects with the currently typed query included', () => {
    const { container } = render(<CatalogFilters filters={filters} params={{}} />);
    fireEvent.change(screen.getByPlaceholderText('نام قطعه یا شماره فنی...'), {
      target: { value: 'دنا بیرونی' },
    });
    const selects = container.querySelectorAll('select');
    fireEvent.change(selects[1], { target: { value: 'c1' } });

    const url = new URL(push.mock.calls[0][0], 'https://shop.test');
    expect(url.searchParams.get('q')).toBe('دنا بیرونی');
    expect(url.searchParams.get('categoryId')).toBe('c1');
  });

  it('clears all filters from the clear button', () => {
    render(<CatalogFilters filters={filters} params={{ q: 'لنت' }} />);
    fireEvent.click(screen.getByText(/پاک کردن فیلترها/));
    expect(push).toHaveBeenCalledWith('/', { scroll: false });
  });

  it('keeps the multi-model story filter when other filters change', () => {
    const { container } = render(
      <CatalogFilters filters={filters} params={{ vehicleModelIds: 'v1,v2' }} />,
    );
    // Arriving from a vehicle story logo: the clear action is offered…
    expect(screen.getByText(/پاک کردن فیلترها/)).toBeTruthy();
    // …and picking a category keeps vehicleModelIds in the URL.
    const selects = container.querySelectorAll('select');
    fireEvent.change(selects[1], { target: { value: 'c1' } });
    const url = new URL(push.mock.calls[0][0], 'https://shop.test');
    expect(url.searchParams.get('vehicleModelIds')).toBe('v1,v2');
    expect(url.searchParams.get('categoryId')).toBe('c1');
  });
});
