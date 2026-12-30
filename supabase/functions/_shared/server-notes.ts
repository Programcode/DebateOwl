// The few sentences the server writes into an answer itself, in the output language.

const NOTES = {
  weighingOff: {
    en: "Weighing analysis was not requested.",
    es: "No se pidió el análisis de la ponderación.",
    hu: "A súlyozás elemzését nem kérted.",
  },
  clarifyEmpty: {
    en: "Clarify mode was requested, but no clarifying questions were returned.",
    es: "Se pidió el modo de aclaración, pero no se recibieron preguntas aclaratorias.",
    hu: "Pontosító módot kértél, de nem érkeztek pontosító kérdések.",
  },
  researchSource: {
    en: "Research source used for this answer",
    es: "Fuente de investigación usada para esta respuesta",
    hu: "A válaszhoz használt forrás",
  },
  fewerCards: {
    en: "Good sources backed {found} of the {wanted} cards you asked for. A broader source type, region or timeframe may find more.",
    es: "Hubo buenas fuentes para {found} de las {wanted} tarjetas que pediste. Con un tipo de fuente, una región o un periodo más amplios puede haber más.",
    hu: "A kért {wanted} kártyából {found} mögé találtunk jó forrást. Tágabb forrástípussal, régióval vagy időszakkal többet is találhatsz.",
  },
  weakSources: {
    en: "Search ran, but the available sources were too weak to cite.",
    es: "Se hizo la búsqueda, pero las fuentes disponibles eran demasiado débiles para citarlas.",
    hu: "A keresés lefutott, de a talált források túl gyengék ahhoz, hogy hivatkozzunk rájuk.",
  },
};

export function serverNote(name: keyof typeof NOTES, language: unknown): string {
  return NOTES[name][language === "es" || language === "hu" ? language : "en"];
}
