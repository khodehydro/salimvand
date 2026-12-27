export const VEHICLE_LOGO_LIMIT = 30;
export const VEHICLE_LOGO_MODELS_LIMIT = 60;

/** One circular vehicle logo in the mobile story row: a locally uploaded
 * square asset plus the vehicle models it stands for. Clicking the logo
 * on the storefront lists products compatible with those models. */
export type VehicleStoryLogo = { path: string; vehicleModelIds: string[] };
export type VehicleStoryLogosSettings = { logos: VehicleStoryLogo[] };

const VEHICLE_LOGO_PATH = /^\/uploads\/site\/vehicle-logo-[a-f0-9]{8}\.webp$/;

/** Only locally uploaded vehicle-logo assets may be published (same trust
 * boundary as the store slider): strict path shape, unique images, every
 * logo tied to at least one vehicle model. */
export function parseVehicleStoryLogos(value: unknown): VehicleStoryLogosSettings | null {
  if (!value || typeof value !== 'object') return null;
  const logos = (value as Record<string, unknown>).logos;
  if (!Array.isArray(logos) || logos.length > VEHICLE_LOGO_LIMIT) return null;
  const seenPaths = new Set<string>();
  const result: VehicleStoryLogo[] = [];
  for (const item of logos) {
    if (!item || typeof item !== 'object') return null;
    const { path, vehicleModelIds } = item as Record<string, unknown>;
    if (typeof path !== 'string' || !VEHICLE_LOGO_PATH.test(path) || seenPaths.has(path)) {
      return null;
    }
    if (
      !Array.isArray(vehicleModelIds) ||
      vehicleModelIds.length === 0 ||
      vehicleModelIds.length > VEHICLE_LOGO_MODELS_LIMIT
    ) {
      return null;
    }
    const ids: string[] = [];
    for (const id of vehicleModelIds) {
      if (typeof id !== 'string' || !id || id.length > 64) return null;
      if (!ids.includes(id)) ids.push(id);
    }
    seenPaths.add(path);
    result.push({ path, vehicleModelIds: ids });
  }
  return { logos: result };
}
