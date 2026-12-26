// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ProductCreateModal } from './ProductCreateModal';

const apiMock = vi.fn();
vi.mock('../lib/api', () => ({ api: (...args: unknown[]) => apiMock(...args) }));
vi.mock('./MediaPicker', () => ({ MediaPicker: () => null }));

const categories = [{ id: 'cat-1', name: 'لنت و ترمز' }];

function renderModal() {
  const onCreated = vi.fn();
  const onClose = vi.fn();
  render(
    <ProductCreateModal
      open
      onClose={onClose}
      onCreated={onCreated}
      categories={categories}
      brands={[]}
      locations={[]}
      vehicles={[]}
      suppliers={[]}
    />,
  );
  return { onCreated, onClose };
}

function fillRequired() {
  fireEvent.change(screen.getByPlaceholderText('مثلاً قاب ستون بالای پژو ۲۰۶'), {
    target: { value: 'لنت جلو' },
  });
  const categorySelect = document.querySelector('option[value="cat-1"]')!.parentElement as HTMLSelectElement;
  fireEvent.change(categorySelect, { target: { value: 'cat-1' } });
}

describe('ProductCreateModal — optional Aparat video', () => {
  beforeEach(() => {
    apiMock.mockReset();
    apiMock.mockImplementation(async (url: string) => {
      if (url === '/products') return { data: { id: 'p-1', name: 'لنت جلو', code: 'P-1' } };
      return { data: [] };
    });
  });
  afterEach(() => cleanup());

  it('shows the video field as optional and renders no embed while empty', () => {
    renderModal();
    const heading = screen.getByRole('heading', { name: /ویدیوی محصول/ });
    const section = heading.closest('section')!;
    expect(section.querySelector('.pcw-badge')?.textContent).toBe('اختیاری');
    expect(document.querySelector('.pcw-video iframe')).toBeNull();
  });

  it('accepts a share link, keeps only the video id, and previews the embed', () => {
    renderModal();
    fireEvent.change(screen.getByPlaceholderText('https://www.aparat.com/v/xxxxx'), {
      target: { value: 'https://www.aparat.com/v/AbCd12?playlist=1' },
    });
    expect(screen.getByText('شناسه ویدیو: AbCd12')).toBeTruthy();
    const frame = document.querySelector('.pcw-video iframe') as HTMLIFrameElement;
    expect(frame.getAttribute('src')).toBe(
      'https://www.aparat.com/video/video/embed/videohash/AbCd12/vt/frame',
    );
  });

  it('blocks submit with a clear error when the video link is invalid', async () => {
    renderModal();
    fillRequired();
    fireEvent.change(screen.getByPlaceholderText('https://www.aparat.com/v/xxxxx'), {
      target: { value: 'نه-معتبر!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /ثبت محصول/ }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('لینک ویدیوی آپارات معتبر نیست');
    expect(apiMock).not.toHaveBeenCalledWith('/products', expect.anything());
  });

  it('sends the normalised aparatVideoId with the product, or null when empty', async () => {
    const { onCreated } = renderModal();
    fillRequired();
    fireEvent.change(screen.getByPlaceholderText('https://www.aparat.com/v/xxxxx'), {
      target: { value: 'https://www.aparat.com/video/video/embed/videohash/Qw3rTy/vt/frame' },
    });
    fireEvent.click(screen.getByRole('button', { name: /ثبت محصول/ }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const body = JSON.parse((apiMock.mock.calls.find((c) => c[0] === '/products')![1] as { body: string }).body);
    expect(body.aparatVideoId).toBe('Qw3rTy');
  });

  it('sends null when no video was entered', async () => {
    const { onCreated } = renderModal();
    fillRequired();
    fireEvent.click(screen.getByRole('button', { name: /ثبت محصول/ }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const body = JSON.parse((apiMock.mock.calls.find((c) => c[0] === '/products')![1] as { body: string }).body);
    expect(body.aparatVideoId).toBeNull();
  });
});
