/** Rodzaje kwestii lektora = nazwy katalogów w voice/<język>/. */
export type VoiceKind = string;
export interface VoiceLine { id: string; text: string }
export type VoiceLines = Record<string, Record<VoiceKind, VoiceLine[]>>;

/** Buduje { język: { rodzaj: [{ id, text }] } } z par [ścieżka pliku .txt, treść]. id = „rodzaj/n”. */
export function buildVoiceLines(entries: [string, string][]): VoiceLines {
  const lines: VoiceLines = {};
  for (const [path, text] of entries) {
    const [, lang, kind, file] = path.match(/voice\/([^/]+)\/([^/]+)\/([^/]+)\.txt$/) || [];
    if (!lang || !text.trim()) continue;
    ((lines[lang] ??= {})[kind] ??= []).push({ id: `${kind}/${file}`, text: text.trim() });
  }
  for (const kinds of Object.values(lines)) {
    for (const list of Object.values(kinds)) list.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  }
  return lines;
}
