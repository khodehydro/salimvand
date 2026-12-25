'use client';

import { useEffect, useState } from 'react';
import { formatPersianNumber } from '@salimvand/shared';
import { UiIcon } from './UiIcon';

function pad2Fa(n: number): string {
  return formatPersianNumber(String(n).padStart(2, '0'));
}

export function formatRemainingFa(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${formatPersianNumber(d)} روز و ${pad2Fa(h)}:${pad2Fa(m)}:${pad2Fa(sec)}`;
  return `${pad2Fa(h)}:${pad2Fa(m)}:${pad2Fa(sec)}`;
}

export function FlashSaleCountdown({
  endsAt,
  initialSeconds,
  compact = false,
}: {
  endsAt: string;
  initialSeconds?: number;
  compact?: boolean;
}) {
  const [remaining, setRemaining] = useState<number>(() => {
    if (typeof initialSeconds === 'number') return Math.max(0, initialSeconds);
    const diff = Math.floor((new Date(endsAt).getTime() - Date.now()) / 1000);
    return Number.isFinite(diff) ? Math.max(0, diff) : 0;
  });

  useEffect(() => {
    const tick = () => {
      const diff = Math.floor((new Date(endsAt).getTime() - Date.now()) / 1000);
      setRemaining(Number.isFinite(diff) ? Math.max(0, diff) : 0);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [endsAt]);

  if (remaining <= 0) return null;

  return (
    <span className={compact ? 'flash-countdown is-compact' : 'flash-countdown'} dir="rtl">
      <UiIcon name="clock" size={compact ? 12 : 14} />
      <span>زمان باقی‌مانده:</span>
      <strong dir="ltr">{formatRemainingFa(remaining)}</strong>
    </span>
  );
}
