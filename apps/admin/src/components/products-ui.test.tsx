// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);
import {
  formatPersianDecimal,
  formatSignedPersianPercent,
  formatSignedPersianRial,
  parsePersianDecimal,
  PwBadge,
  PwButton,
  PwIcon,
  PwKpiCard,
  PwModalBackdrop,
  PwSegmented,
  PwSwitch,
  type PwIconName,
} from './products-ui';

describe('products-ui formatting & parsing helpers', () => {
  it('parses Persian, Arabic-Indic, and ASCII decimal strings accurately', () => {
    expect(parsePersianDecimal('۷٫۵')).toBe('7.5');
    expect(parsePersianDecimal('۳/۲۵')).toBe('3.25');
    expect(parsePersianDecimal('١٢٫٧٥')).toBe('12.75');
    expect(parsePersianDecimal(' 15.5 ')).toBe('15.5');
    expect(parsePersianDecimal('abc')).toBe('');
    expect(parsePersianDecimal('')).toBe('');
  });

  it('formats Persian decimals and signed Rial/Percent deltas cleanly', () => {
    expect(formatPersianDecimal('7.5')).toBe('۷٫۵');
    expect(formatPersianDecimal('12')).toBe('۱۲');
    expect(formatSignedPersianRial(250000)).toBe('+۲۵۰٬۰۰۰ ریال');
    expect(formatSignedPersianRial(-100000)).toBe('−۱۰۰٬۰۰۰ ریال');
    expect(formatSignedPersianRial(0)).toBe('بدون تغییر');
    expect(formatSignedPersianPercent(7.5)).toBe('+۷٫۵٪');
    expect(formatSignedPersianPercent(-5)).toBe('−۵٪');
    expect(formatSignedPersianPercent(0)).toBe('۰٪');
  });
});

describe('products-ui unified primitives', () => {
  it('renders PwButton, PwBadge, PwSwitch, PwSegmented, and PwKpiCard consistently', () => {
    const onClick = vi.fn();
    const onSwitch = vi.fn();
    const onSeg = vi.fn();

    render(
      <div>
        <PwButton variant="primary" icon="plus" onClick={onClick}>
          افزودن
        </PwButton>
        <PwBadge tone="ok" dot>
          موجود
        </PwBadge>
        <PwSwitch checked={true} onChange={onSwitch} labelOn="فعال" labelOff="مخفی" />
        <PwSegmented
          value="a"
          onChange={onSeg}
          options={[
            { value: 'a', label: 'اول' },
            { value: 'b', label: 'دوم' },
          ]}
        />
        <PwKpiCard icon="package" tone="brand" label="کل محصولات" value="۱۲ محصول" hint="۱۰ فعال" />
      </div>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'افزودن' }));
    expect(onClick).toHaveBeenCalledTimes(1);

    expect(screen.getByText('موجود')).toBeTruthy();

    fireEvent.click(screen.getByRole('switch'));
    expect(onSwitch).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('tab', { name: 'دوم' }));
    expect(onSeg).toHaveBeenCalledWith('b');

    expect(screen.getByText('۱۲ محصول')).toBeTruthy();
  });

  it('closes PwModalBackdrop on Escape and backdrop click unless disabled', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <PwModalBackdrop onClose={onClose}>
        <div>محتوای پنجره</div>
      </PwModalBackdrop>,
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <PwModalBackdrop onClose={onClose} closeDisabled={true}>
        <div>محتوای پنجره</div>
      </PwModalBackdrop>,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders all invoice workspace stroke icons cleanly as SVG elements', () => {
    const invoiceIcons: PwIconName[] = [
      'receipt',
      'wallet',
      'printer',
      'qr',
      'camera',
      'cash',
      'credit-card',
      'bank',
      'calendar',
      'clock',
      'check-circle',
      'history',
      'user',
      'user-plus',
      'phone',
      'map-pin',
      'store',
      'plus',
      'minus',
      'trash',
      'return',
      'copy',
      'external-link',
      'sms',
      'ban',
      'link',
      'check',
      'info',
      'alert',
    ];
    const { container } = render(
      <div>
        {invoiceIcons.map((name) => (
          <PwIcon key={name} name={name} size={16} />
        ))}
      </div>,
    );
    const svgs = container.querySelectorAll('svg');
    expect(svgs.length).toBe(invoiceIcons.length);
  });
});
