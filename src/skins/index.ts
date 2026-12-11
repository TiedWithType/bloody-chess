import type { SharedMaterials } from '../scene/SceneManager.ts';
import type { Skin, SkinContext } from './Skin.ts';

/**
 * Rejestr skórek. Każda ładuje się dopiero, gdy jest potrzebna (osobny plik po zbudowaniu).
 * Kolejność = kolejność w menu; pierwsza jest domyślna.
 */
export const SKINS = {
  heroes: async (ctx: SkinContext, materials: SharedMaterials): Promise<Skin> =>
    new (await import('./heroes/HeroesSkin.ts')).HeroesSkin(ctx, materials),
  legacy: async (ctx: SkinContext, materials: SharedMaterials): Promise<Skin> =>
    new (await import('./legacy/LegacySkin.ts')).LegacySkin(ctx, materials),
} as const;

export type SkinId = keyof typeof SKINS;
export const SKIN_IDS = Object.keys(SKINS) as SkinId[];
export const isSkinId = (value: unknown): value is SkinId => typeof value === 'string' && value in SKINS;
