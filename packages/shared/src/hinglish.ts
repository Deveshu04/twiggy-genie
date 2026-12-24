export interface HinglishSignals {
  isHinglish: boolean;
  hints: string[];
}

const HINGLISH_TERMS: ReadonlyArray<{ pattern: RegExp; hint: string | null }> = [
  { pattern: /\b(?:teekha|tikha|chatpata|masaledar|mirchi)\b/, hint: "spicy (min_spice 3)" },
  { pattern: /\b(?:kam mirch|kam teekha|kam tikha|halka)\b/, hint: "mild or light (max_spice 2)" },
  { pattern: /\b(?:meetha|mithai)\b/, hint: "dessert" },
  { pattern: /\b(?:sasta|kam daam)\b/, hint: "cheap" },
  { pattern: /\b(?:jaldi|fatafat|turant)\b/, hint: "fast delivery" },
  { pattern: /\bshakahari\b/, hint: "vegetarian" },
  { pattern: /\bbina (?:pyaaz|lehsun)\b/, hint: "no onion or garlic (Jain-friendly)" },
  { pattern: /\b(?:ke andar|se kam)\b/, hint: "the number before this is an upper limit" },
  {
    pattern: /\b(?:khana|khaana|chahiye|mangwa|mangao|bhook|karo|kardo|kar do|haan|nahi|mujhe|kuch|kya|wala|wali|hai)\b/,
    hint: null
  }
];

export function parseHinglishSignals(input: string): HinglishSignals {
  const lower = input.toLowerCase();
  const matched = HINGLISH_TERMS.filter(({ pattern }) => pattern.test(lower));
  return {
    isHinglish: matched.length > 0 || /[\u0900-\u097F]/.test(input),
    hints: matched.flatMap(({ hint }) => (hint ? [hint] : []))
  };
}

const CONSENT =
  /(?<!\p{L})(?:yes|yep|yeah|yup|haan|han|haanji|hanji|ok|okay|sure|confirm|confirmed|proceed|chalega|go ahead|theek hai|thik hai|kar do|kardo|place (?:the |my |this )?order|हाँ|हां|ठीक है|कर दो)(?![\p{L}\p{M}])/u;

const CONSENT_VOCABULARY = new Set(
  (
    "yes yep yeah yup haan han haanji hanji ji ok okay sure confirm confirmed proceed chalega go ahead " +
    "theek thik hai kar do kardo karo place the my this order it that please now again and i bhai done " +
    "हाँ हां जी ठीक है कर दो ऑर्डर"
  ).split(" ")
);

export function isExplicitConsent(input: string): boolean {
  const lower = input.trim().toLowerCase();
  if (lower.includes("?")) {
    return false;
  }
  const words = lower.match(/[\p{L}\p{M}\p{N}'’]+/gu) ?? [];
  return (
    words.length > 0 &&
    CONSENT.test(lower) &&
    words.every((word) => CONSENT_VOCABULARY.has(word))
  );
}
