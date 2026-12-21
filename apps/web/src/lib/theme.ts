export type Theme = "dark" | "light";

export const THEME_KEY = "rowzero-theme";
export const LIGHT_CLASS = "light";

/** Runs inline in <head> before first paint; dark is the default, so only "light" needs a class. */
export const THEME_INIT_SCRIPT = `try{if(localStorage.getItem("${THEME_KEY}")==="${LIGHT_CLASS}")document.documentElement.classList.add("${LIGHT_CLASS}")}catch(e){}`;
