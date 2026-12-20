// What ads exist and where they can appear. Shared by the app and the admin page.
// Adding a new kind of ad = a folder under ads/ plus an entry in AD_TYPES.
// Its `settings` list is all the admin page needs to build a form for it.

// Ad points: moments in the app when rules are checked.
// `qualifiers` lists the extra criteria that make sense at that point.
export const AD_POINTS = [
  { id: "app-open", label: "App opened", qualifiers: [] },
  { id: "enter-level", label: "Level entered", qualifiers: ["difficulty", "levels"] },
  { id: "puzzle-solved", label: "Puzzle solved", qualifiers: ["difficulty", "levels"] },
  { id: "moves", label: "After moves", qualifiers: ["difficulty", "levels", "everyMoves"] },
];

export const DIFFICULTIES = [
  { id: "simple", label: "Simple" },
  { id: "easy", label: "Easy" },
  { id: "intermediate", label: "Intermediate" },
  { id: "expert", label: "Expert" },
];

// Settings every ad has, handled by the ad frame itself.
export const COMMON_SETTINGS = [
  { key: "skipAfter", label: "Close button appears after (seconds)", type: "number", min: 0, max: 60, default: 3 },
];

// Setting types: text, textarea, number, image, url.
export const AD_TYPES = {
  "pet-crush": {
    label: "Pet Crush",
    path: "ads/pet-crush/index.html",
    settings: [
      { key: "headline", label: "Headline", type: "text", default: "Match 3. Become legend." },
      { key: "goal", label: "Score to win", type: "number", min: 100, max: 100000, default: 1500 },
      { key: "moves", label: "Moves", type: "number", min: 5, max: 200, default: 20 },
    ],
  },
  "cinnabon-clicker": {
    label: "Cinnabon Clicker",
    path: "ads/cinnabon-clicker/index.html",
    settings: [
      { key: "headline", label: "Headline", type: "text", default: "Click. Bake. Repeat." },
      { key: "goal", label: "Cinnabons to win", type: "number", min: 1, max: 100000, default: 50 },
    ],
  },
  "image-popup": {
    label: "Image popup",
    path: "ads/image-popup/index.html",
    settings: [
      { key: "image", label: "Image", type: "image", default: "" },
      { key: "caption", label: "Caption", type: "textarea", default: "" },
      { key: "link", label: "Button link (optional)", type: "url", default: "" },
      { key: "linkText", label: "Button text", type: "text", default: "Learn more" },
    ],
  },
};

export function allSettingsFor(type) {
  return [...COMMON_SETTINGS, ...(AD_TYPES[type]?.settings || [])];
}

// Settings with defaults filled in for anything the rule leaves out.
export function resolveSettings(type, settings = {}) {
  const out = {};
  for (const s of allSettingsFor(type)) {
    const v = settings[s.key];
    out[s.key] = v === undefined || v === null || v === "" ? s.default : v;
  }
  return out;
}

export const EMPTY_CONFIG = { version: 1, globalCooldownMinutes: 0, rules: [] };

// A new rule: every criterion defaults to "any".
export function newRule(id) {
  return {
    id,
    name: "New rule",
    enabled: true,
    point: "any",
    from: "",
    to: "",
    probability: 1,
    cooldownMinutes: 0,
    difficulty: [],
    levels: "",
    everyMoves: 0,
    ad: "image-popup",
    settings: {},
  };
}
