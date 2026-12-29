export const DEFAULT_VOICE = "edge:vi-VN-HoaiMyNeural";
export const VOICE_LABEL = "Hoai My";
/** One voice ships; the composer still needs it as an option list. */
export const VOICE_OPTIONS = [{ value: DEFAULT_VOICE, label: VOICE_LABEL }];
/** How fast the reader itself speaks — this is baked into the generated audio. */
export const GENERATE_RATES = [1, 0.9, 1.15, 1.3].map((value) => ({ value, label: `${value}x` }));
export const IDLE_STATUS = "Pick a chapter to start listening";

/** A slider drag is hundreds of values; the settings row is written once the hand rests. */
export const SETTINGS_PUSH_MS = 400;

/** The four settings in the order they reach the server, as one string to compare against. */
export const settingsSignature = ({ voice, playbackRate, generateRate, volume }) =>
  `${voice}|${playbackRate}|${generateRate}|${volume}`;
