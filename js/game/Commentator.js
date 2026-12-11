/**
 * Komentator AI: tylko w artefakcie Claude — możliwości `sample` (zapytanie do Claude'a)
 * i `tts` (głos Claude'a), dostępne dla osób z organizacji właściciela. Poza artefaktem
 * (np. na Vercelu) przycisk się chowa, a dymki używają gotowych tekstów.
 */
const LIMITS = { comment: 160, reaction: 60 };

export class Commentator {
  constructor({ onAvailability } = {}) {
    this.sample = null;
    this.tts = null;
    this.enabled = false;
    this.pending = false;
    this.cooldownUntil = 0;
    this.onAvailability = onAvailability || (() => {});
    this.ready = this.connect();
  }

  async connect() {
    const claude = typeof window !== 'undefined' ? window.claude : null;
    if (!claude?.use) return;
    const [sample, tts] = await Promise.all([
      claude.use('sample').catch(() => null),
      claude.use('tts').catch(() => null),
    ]);
    this.sample = sample;
    this.tts = tts;
    this.onAvailability(!!sample);
  }

  get available() { return !!this.sample; }

  /**
   * event: { text, victimLabel, attackerLabel, moveNumber, material }
   * Zwraca { comment, victim: string[], attacker: string[] } albo null.
   */
  async comment(event) {
    if (!this.enabled || !this.available || this.pending || Date.now() < this.cooldownUntil) return null;
    this.pending = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const value = await this.sample.json(buildPrompt(event), { modelTier: 'quick', signal: controller.signal, cache: false });
      return sanitize(value);
    } catch (error) {
      if (error?.code === 'not_granted') {
        this.enabled = false;
        this.sample = null;
        this.onAvailability(false);
      } else if (error?.code === 'rate_limited') {
        this.cooldownUntil = Date.now() + 30000;
      }
      return null;
    } finally {
      clearTimeout(timer);
      this.pending = false;
    }
  }
}

function buildPrompt(event) {
  return `Jesteś komentatorem groteskowej gry fantasy „Krwawe szachy” (ang. „Bloody Chess”): figury szachowe to wojownicy, którzy przy biciu toczą pojedynek jak w bijatyce i kończą go efektowną egzekucją. Ton: czarny humor, przesada, energia areny, jak u komentatora walk. Bez wulgaryzmów, bez emoji. Wszystkie teksty odpowiedzi napisz ${event.language === 'en' ? 'po angielsku' : 'po polsku'}.

Zdarzenie: ${event.text}
Ruch nr ${event.moveNumber}. Materiał: białe ${event.material.w}, czarne ${event.material.b}.

Odpowiedz wyłącznie obiektem JSON:
{"comment": "jedno zdanie komentatora, najwyżej 18 słów",
 "victim": ["okrzyk figury ze strony ${event.victimLabel}, najwyżej 6 słów", "drugi, inny okrzyk"],
 "attacker": ["okrzyk figury ze strony ${event.attackerLabel}, najwyżej 6 słów"]}`;
}

function sanitize(value) {
  if (!value || typeof value !== 'object') return null;
  const text = (s, max) => typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '';
  const list = (a, n) => Array.isArray(a) ? a.map(s => text(s, LIMITS.reaction)).filter(Boolean).slice(0, n) : [];
  const result = { comment: text(value.comment, LIMITS.comment), victim: list(value.victim, 2), attacker: list(value.attacker, 1) };
  return result.comment || result.victim.length ? result : null;
}
