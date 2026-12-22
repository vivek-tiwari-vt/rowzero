export type Theme = "dark" | "light";

export const THEME_KEY = "rowzero-theme";
export const LIGHT_CLASS = "light";

/** Runs inline in <head> before first paint. Light is the default and carries the class; only a stored "dark" goes without it. */
export const THEME_INIT_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}")}catch(e){}if(t!=="dark")document.documentElement.classList.add("${LIGHT_CLASS}")`;
