/**
 * Kwestie lektora. Nagrania offline: model Piper, głos pl_PL-darkman (CC0), obróbka ffmpeg —
 * pliki audio/voice/<id>.mp3. Na Vercelu te same kwestie czyta głos AI (/api/line).
 */
export const VOICE_LINES = {
  fight: [{ id: "fight_1", text: "Do walki!" }, { id: "fight_2", text: "Do boju!" }, { id: "fight_3", text: "Niech poleje się krew!" }, { id: "fight_4", text: "Tylko jeden przeżyje!" }],
  firstBlood: [{ id: "first_blood", text: "Pierwsza krew!" }],
  execution: [{ id: "execution", text: "Czas na egzekucję!" }],
  decap: [{ id: "decap_1", text: "Dekapitacja!" }, { id: "decap_2", text: "Głowa spada z karku!" }],
  bisect: [{ id: "bisect_1", text: "Rozpłatanie!" }, { id: "bisect_2", text: "Przecięty na pół!" }],
  smash: [{ id: "smash_1", text: "Zmiażdżony!" }, { id: "smash_2", text: "Zmielony na miazgę!" }],
  explode: [{ id: "explode_1", text: "Rozerwanie!" }, { id: "explode_2", text: "Rozsadzony od środka!" }],
  dismember: [{ id: "dismember_1", text: "Krwawa rzeź!" }, { id: "dismember_2", text: "Kawałek po kawałku!" }],
  check: [{ id: "check_1", text: "Szach dla króla!" }, { id: "check_2", text: "Król jest w opałach!" }],
  promotion: [{ id: "promo_1", text: "Awans piona!" }, { id: "promo_2", text: "Nowa figura na polu bitwy!" }],
  mateWhite: [{ id: "mate_white", text: "To jest szach mat! Zwyciężają białe!" }],
  mateBlack: [{ id: "mate_black", text: "To jest szach mat! Zwyciężają czarne!" }],
  draw: [{ id: "draw", text: "Remis. Nikt nie wygrał." }],
  title: [{ id: "title", text: "Witajcie w krwawych szachach!" }],
};
