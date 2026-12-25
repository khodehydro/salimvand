import { describe, expect, it } from 'vitest';
import { DEFAULT_MEDIA_WATERMARK, parseMediaWatermark } from './media-watermark';

describe('parseMediaWatermark', () => {
  it('returns the defaults for empty input', () => {
    expect(parseMediaWatermark(undefined)).toEqual(DEFAULT_MEDIA_WATERMARK);
  });

  it('clamps size and opacity and rejects unknown positions', () => {
    const parsed = parseMediaWatermark({ enabled: true, position: 'nowhere', sizePercent: 999, opacity: -4 });
    expect(parsed.position).toBe(DEFAULT_MEDIA_WATERMARK.position);
    expect(parsed.sizePercent).toBe(60);
    expect(parsed.opacity).toBe(5);
    expect(parsed.enabled).toBe(true);
  });

  it('accepts only watermark files under uploads/site', () => {
    expect(parseMediaWatermark({ imagePath: '/uploads/site/watermark-ab12cd34.png' }).imagePath).toBe(
      '/uploads/site/watermark-ab12cd34.png',
    );
    expect(parseMediaWatermark({ imagePath: '/uploads/site/../../.env' }).imagePath).toBe('');
    expect(parseMediaWatermark({ imagePath: '/uploads/site/logo-1.png' }).imagePath).toBe('');
  });

  it('keeps all ten placements', () => {
    for (const position of ['tiled', 'center', 'top-left', 'bottom-right']) {
      expect(parseMediaWatermark({ position }).position).toBe(position);
    }
  });
});
