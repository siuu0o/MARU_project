import type { Lighting } from '../../lib/api/generated/contract';
export const defaults = { ambient: 1.4, intensity: 2, color: '#ffffff', x: 4, y: 12, z: 3 };
export type Settings = typeof defaults;
export const fromLighting = (lighting?: Lighting): Settings => lighting ? { ambient: lighting.ambientIntensity, intensity: lighting.directional.intensity, color: lighting.directional.color, x: lighting.directional.xM, y: lighting.directional.yM, z: lighting.directional.zM } : defaults;
export const toLighting = (settings: Settings): Lighting => ({ ambientIntensity: settings.ambient, directional: { color: settings.color, intensity: settings.intensity, xM: settings.x, yM: settings.y, zM: settings.z } });
