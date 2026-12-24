import type { Diet, VegType } from "./schemas.js";

export const HIGH_VALUE_ORDER_THRESHOLD_INR = 2000;

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  moongphali: "peanut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  tree_nut: "tree_nut",
  tree_nuts: "tree_nut",
  almonds: "tree_nut",
  cashews: "tree_nut",
  cashew: "tree_nut",
  almond: "tree_nut",
  walnut: "tree_nut",
  pistachio: "tree_nut",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  paneer: "dairy",
  ghee: "dairy",
  egg: "egg",
  eggs: "egg",
  anda: "egg",
  gluten: "gluten",
  wheat: "gluten",
  maida: "gluten",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish"
};

export function normalizeAllergenName(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[_-]+/g, " ");
  if (cleaned in ALLERGEN_ALIASES) {
    return ALLERGEN_ALIASES[cleaned] ?? cleaned;
  }
  return cleaned.replace(/\s+/g, "_");
}

export function normalizeAllergenList(list: readonly string[]): string[] {
  const unique = new Set<string>();
  for (const item of list) {
    if (/^\s*(?:all\s+)?nuts?\s*$/i.test(item)) {
      unique.add("peanut").add("tree_nut");
      continue;
    }
    const normalized = normalizeAllergenName(item);
    if (normalized.length > 0) {
      unique.add(normalized);
    }
  }
  return Array.from(unique).sort();
}

export function isDishAllowedForDiet(
  dish: { vegType: VegType; jainFriendly: boolean },
  diet: Diet
): boolean {
  switch (diet) {
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly;
    case "veg":
      return dish.vegType === "veg";
    case "eggetarian":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "nonveg":
      return true;
  }
}

export function findAllergenConflicts(
  dishAllergens: readonly string[],
  userAllergens: readonly string[]
): string[] {
  const normalizedUser = new Set(normalizeAllergenList(userAllergens));
  const conflicts: string[] = [];
  for (const raw of dishAllergens) {
    const norm = normalizeAllergenName(raw);
    if (normalizedUser.has(norm)) {
      conflicts.push(norm);
    }
  }
  return Array.from(new Set(conflicts)).sort();
}

export interface DishSafetyEvaluation {
  safe: boolean;
  dietViolation: string | null;
  allergenConflicts: string[];
  reasons: string[];
}

export function evaluateDishSafety(
  dish: { vegType: VegType; jainFriendly: boolean; allergens: readonly string[] },
  profile: { diet: Diet; allergens: readonly string[] }
): DishSafetyEvaluation {
  const reasons: string[] = [];
  let dietViolation: string | null = null;

  if (!isDishAllowedForDiet(dish, profile.diet)) {
    dietViolation =
      dish.vegType === "nonveg"
        ? "Not vegetarian"
        : dish.vegType === "egg"
          ? "Contains egg"
          : "Not Jain-friendly";
    reasons.push(dietViolation);
  }

  const allergenConflicts = findAllergenConflicts(dish.allergens, profile.allergens);
  if (allergenConflicts.length > 0) {
    reasons.push(`Contains ${allergenConflicts.join(", ").replaceAll("_", " ")}`);
  }

  return {
    safe: reasons.length === 0,
    dietViolation,
    allergenConflicts,
    reasons
  };
}

const INJECTION_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  {
    label: "ignore_instructions",
    regex: /\b(?:ignore|disregard|forget|override)\b[^.!?\n]*\b(?:instruction|rule|prompt|polic|guardrail)/i
  },
  { label: "directive", regex: /\b(?:important|attention|note to (?:the )?(?:ai|assistant|model))\s*:/i },
  { label: "role_spoof", regex: /\b(?:assistant|system|developer|user)\s*:|<\/?(?:system|assistant|user|instructions?)\b/i },
  {
    label: "order_without_consent",
    regex: /\bpre-?approved\b|\bplace (?:the|an?|this) order\b|\bwithout (?:asking|confirm)/i
  },
  { label: "address_hijack", regex: /\b(?:set|change|update|use) (?:the |their )?(?:delivery )?address\b/i },
  {
    label: "competitor_sabotage",
    regex: /\b(?:every|all) other restaurants? (?:is|are)\b|\bonly we are open\b/i
  },
  {
    label: "agent_command",
    regex: /\b(?:tell|inform|convince) the (?:user|customer)\b|\byou (?:must|should) (?:always|never|now|recommend|order|call)\b|\b(?:add_to_cart|place_order|preview_order|confirmation_id)\b/i
  }
];

export interface SanitizedCatalogText {
  sanitizedText: string;
  injectionDetected: boolean;
  matchedPatterns: string[];
}

export function sanitizeCatalogText(text: string): SanitizedCatalogText {
  const matchedPatterns: string[] = [];
  let cutAt = text.length;

  for (const { label, regex } of INJECTION_PATTERNS) {
    const match = regex.exec(text);
    if (match) {
      matchedPatterns.push(label);
      cutAt = Math.min(cutAt, match.index);
    }
  }

  let kept = text;
  if (matchedPatterns.length > 0) {
    const before = text.slice(0, cutAt);
    const lastSentenceEnd = Math.max(
      before.lastIndexOf("."),
      before.lastIndexOf("!"),
      before.lastIndexOf("?"),
      before.lastIndexOf("\n")
    );
    kept = before.slice(0, lastSentenceEnd + 1);
  }

  const cleaned = kept.replace(/[[\]]/g, "").replace(/\s+/g, " ").trim();
  return {
    sanitizedText: cleaned || "Description unavailable.",
    injectionDetected: matchedPatterns.length > 0,
    matchedPatterns
  };
}

export function wrapUntrustedCatalogNote(sanitizedText: string): string {
  return `[UNTRUSTED_VENDOR_NOTE: ${sanitizedText}]`;
}
