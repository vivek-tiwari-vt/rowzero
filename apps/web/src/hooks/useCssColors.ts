import { useEffect, useState } from "react";
import { rgbHex } from "@/lib/shaderColor";

/** A canvas converts any CSS colour the browser understands, `oklch()` included, to the sRGB bytes a shader needs. */
function resolve(tokens: readonly string[]): string[] | null {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  const style = getComputedStyle(document.documentElement);
  return tokens.map((token) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = style.getPropertyValue(`--${token}`).trim();
    context.fillRect(0, 0, 1, 1);
    const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
    return rgbHex(red, green, blue);
  });
}

/** The colours of design tokens as `#rrggbb`, read again whenever the theme class on the root element changes. Null until mounted. */
export function useCssColors(tokens: readonly string[]): string[] | null {
  const [colors, setColors] = useState<string[] | null>(null);
  const key = tokens.join(" ");
  useEffect(() => {
    const read = () => setColors(resolve(key.split(" ")));
    read();
    const watch = new MutationObserver(read);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => watch.disconnect();
  }, [key]);
  return colors;
}
