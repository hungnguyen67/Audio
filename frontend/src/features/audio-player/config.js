export const DEFAULT_VOICE = "edge:vi-VN-HoaiMyNeural";
export const VOICES = [
  { value: "edge:vi-VN-HoaiMyNeural", label: "Hoai My" },
];
/** How fast the reader itself speaks — this is baked into the generated audio. */
export const GENERATE_RATES = [1, 0.9, 1.15, 1.3].map((value) => ({ value, label: `${value}x` }));
export const IDLE_STATUS = "Pick a chapter to start listening";
