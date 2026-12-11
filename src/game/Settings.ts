import { LEVELS, type Level, type Side } from '../chess/engine.ts';
import { isSkinId, type SkinId } from '../skins/index.ts';

/** Ustawienia zapamiętane między wizytami (język ma własny zapis w i18n). */
export interface Preferences { level: Level; side: Side; skin: SkinId }

const SETTINGS_KEY = 'krwawe-szachy-settings';
const LEGACY_SKIN_KEY = 'krwawe-szachy-skin';

export function loadPreferences(): Preferences {
  const preferences: Preferences = { level: 'normal', side: 'w', skin: 'heroes' };
  try {
    const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    if (stored.level in LEVELS) preferences.level = stored.level;
    if (stored.side === 'b') preferences.side = 'b';
    const skin = stored.skin ?? localStorage.getItem(LEGACY_SKIN_KEY);
    if (isSkinId(skin)) preferences.skin = skin;
  } catch { /* brak pamięci albo uszkodzony zapis: wartości domyślne */ }
  return preferences;
}

export function savePreferences(preferences: Preferences) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(preferences)); } catch { /* brak pamięci */ }
}
