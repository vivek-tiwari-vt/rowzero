const byte = (value: number) => Math.min(255, Math.max(0, Math.round(value))).toString(16).padStart(2, "0");

/** The `#rrggbb` string the Paper Shaders components accept, from 0 to 255 channels. */
export const rgbHex = (red: number, green: number, blue: number): string => `#${byte(red)}${byte(green)}${byte(blue)}`;
