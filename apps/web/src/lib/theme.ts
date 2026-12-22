export type Theme = "dark" | "light";

export const THEME_KEY = "rowzero-theme";
export const LIGHT_CLASS = "light";

/** Runs inline in <head> before first paint. Light is the default and carries the class; only a stored "dark" goes without it. */
export const THEME_INIT_SCRIPT = `try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)})}catch(e){}if(t!=="dark")document.documentElement.classList.add(${JSON.stringify(LIGHT_CLASS)})`;
