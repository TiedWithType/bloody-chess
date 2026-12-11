/** Buduje { język: { rodzaj: [{ id, text }] } } z par [ścieżka pliku .txt, treść]. */
export function buildVoiceLines(entries) {
  const lines = {};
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
