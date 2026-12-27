import { describe, expect, it } from 'vitest';
import { parseVehicleStoryLogos } from './vehicle-logos';

const LOGO = '/uploads/site/vehicle-logo-a1b2c3d4.webp';

describe('vehicle story logos settings', () => {
  it('accepts an empty list and a well-formed logo', () => {
    expect(parseVehicleStoryLogos({ logos: [] })).toEqual({ logos: [] });
    expect(
      parseVehicleStoryLogos({ logos: [{ path: LOGO, vehicleModelIds: ['m1', 'm2'] }] }),
    ).toEqual({ logos: [{ path: LOGO, vehicleModelIds: ['m1', 'm2'] }] });
  });

  it('dedupes repeated model ids within a logo', () => {
    expect(
      parseVehicleStoryLogos({ logos: [{ path: LOGO, vehicleModelIds: ['m1', 'm1'] }] }),
    ).toEqual({ logos: [{ path: LOGO, vehicleModelIds: ['m1'] }] });
  });

  it('rejects foreign paths, duplicate images and model-less logos', () => {
    expect(
      parseVehicleStoryLogos({
        logos: [{ path: '/uploads/products/x.webp', vehicleModelIds: ['m1'] }],
      }),
    ).toBeNull();
    expect(
      parseVehicleStoryLogos({
        logos: [
          { path: LOGO, vehicleModelIds: ['m1'] },
          { path: LOGO, vehicleModelIds: ['m2'] },
        ],
      }),
    ).toBeNull();
    expect(parseVehicleStoryLogos({ logos: [{ path: LOGO, vehicleModelIds: [] }] })).toBeNull();
    expect(parseVehicleStoryLogos(null)).toBeNull();
    expect(parseVehicleStoryLogos({})).toBeNull();
  });
});
