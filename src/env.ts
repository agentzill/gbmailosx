/** True inside the desktop shell; false in a plain browser (Demo Mode only). */
export const inTauri = (): boolean => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
