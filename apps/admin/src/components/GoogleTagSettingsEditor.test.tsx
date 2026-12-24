// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_GOOGLE_TAG_SETTINGS, type GoogleTagSettings } from '@salimvand/shared';
import { GoogleTagSettingsEditor } from './GoogleTagSettingsEditor';

function Editor({ initial = DEFAULT_GOOGLE_TAG_SETTINGS }: { initial?: GoogleTagSettings }) {
  const [value, setValue] = useState<GoogleTagSettings>(initial);
  return <GoogleTagSettingsEditor value={value} onChange={setValue} />;
}

afterEach(() => {
  cleanup();
});

describe('GoogleTagSettingsEditor', () => {
  it('shows default GTM-P4CGDZGR enabled with the gtm.js script URL preview', () => {
    render(<Editor />);
    const checkbox = screen.getByRole('checkbox') as HTMLInputElement;
    const input = screen.getByLabelText('شناسهٔ تگ گوگل (Google Tag ID)') as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
    expect(input.value).toBe('GTM-P4CGDZGR');
    expect(screen.getByText(/googletagmanager\.com\/gtm\.js\?id=GTM-P4CGDZGR/)).toBeTruthy();
  });

  it('normalizes a pasted Google <script> snippet on blur and switches preview for GA4 G- IDs', () => {
    render(<Editor />);
    const input = screen.getByLabelText('شناسهٔ تگ گوگل (Google Tag ID)') as HTMLInputElement;
    fireEvent.change(input, {
      target: {
        value:
          '<script async src="https://www.googletagmanager.com/gtag/js?id=g-abc1234567"></script>',
      },
    });
    fireEvent.blur(input);
    expect(input.value).toBe('G-ABC1234567');
    expect(screen.getByText(/googletagmanager\.com\/gtag\/js\?id=G-ABC1234567/)).toBeTruthy();
  });

  it('allows disabling Google Analytics cleanly', () => {
    render(<Editor />);
    fireEvent.click(screen.getByRole('checkbox'));
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
    expect(
      screen.getByText(/در حالت غیرفعال، هیچ کدی از گوگل در سایت بارگذاری نمی‌شود/),
    ).toBeTruthy();
    expect(screen.queryByText(/googletagmanager\.com/)).toBeNull();
  });
});
