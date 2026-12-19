import type { Lighting } from '../../lib/api/generated/contract';
// spotColor/spot: artwork spotlights (ADR-0013). spot is a multiplier: 1 = the built-in brightness, 0 = off.
export const defaults = { ambient: 1.4, intensity: 2, color: '#ffffff', x: 4, y: 12, z: 3, spotColor: '#ffe8c9', spot: 1 };
export type Settings = typeof defaults;
export const fromLighting = (lighting?: Lighting): Settings => lighting ? { ambient: lighting.ambientIntensity, intensity: lighting.directional.intensity, color: lighting.directional.color, x: lighting.directional.xM, y: lighting.directional.yM, z: lighting.directional.zM,
  spotColor: lighting.spot?.color ?? defaults.spotColor, spot: lighting.spot?.intensity ?? defaults.spot } : defaults;
/** The optional spot field is only sent when it differs from the built-in look, so untouched layouts keep the same stored shape. */
export const toLighting = (settings: Settings): Lighting => ({ ambientIntensity: settings.ambient, directional: { color: settings.color, intensity: settings.intensity, xM: settings.x, yM: settings.y, zM: settings.z },
  ...(settings.spot === defaults.spot && settings.spotColor.toLowerCase() === defaults.spotColor ? {} : { spot: { color: settings.spotColor, intensity: settings.spot } }) });
