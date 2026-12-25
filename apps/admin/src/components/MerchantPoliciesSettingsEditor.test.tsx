// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_MERCHANT_POLICIES } from '@salimvand/shared';
import { MerchantPoliciesSettingsEditor } from './MerchantPoliciesSettingsEditor';

afterEach(() => cleanup());

describe('MerchantPoliciesSettingsEditor', () => {
  it('toggles shipping & return policy structured data controls and emits validated updates', () => {
    const onChange = vi.fn();
    render(
      <MerchantPoliciesSettingsEditor
        value={{
          shipping: { ...DEFAULT_MERCHANT_POLICIES.shipping },
          returns: { ...DEFAULT_MERCHANT_POLICIES.returns },
        }}
        onChange={onChange}
      />,
    );

    expect(screen.getByText(/سیاست ارسال و مرجوعی در گوگل/)).toBeTruthy();
    expect(screen.getByText(/در حالت غیرفعال/)).toBeTruthy();

    const shippingToggle = screen.getByLabelText(/درج ساختار شرایط ارسال به سراسر ایران در گوگل/);
    fireEvent.click(shippingToggle);
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        shipping: expect.objectContaining({ enabled: true }),
      }),
    );

    const returnsToggle = screen.getByLabelText(/درج ساختار سیاست مرجوعی قطعات در گوگل/);
    fireEvent.click(returnsToggle);
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        returns: expect.objectContaining({ enabled: true }),
      }),
    );
  });

  it('shows inline validation feedback when enabled policy has invalid day bounds', () => {
    render(
      <MerchantPoliciesSettingsEditor
        value={{
          shipping: {
            ...DEFAULT_MERCHANT_POLICIES.shipping,
            enabled: true,
            handlingMinDays: 5,
            handlingMaxDays: 2,
          },
          returns: { ...DEFAULT_MERCHANT_POLICIES.returns },
        }}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByText(/حداکثر زمان آماده‌سازی نمی‌تواند کمتر/)).toBeTruthy();
  });
});
