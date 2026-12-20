import "./styles.css";
import { App } from "./app";
import { invoke } from "@tauri-apps/api/core";
import { inTauri } from "./env";

// Links in mail open in the default browser, never inside the app window.
document.addEventListener("click", (e) => {
  const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[href]");
  if (!a || !/^https?:/i.test(a.href)) return;
  e.preventDefault();
  if (inTauri()) void invoke("plugin:opener|open_url", { url: a.href });
  else window.open(a.href, "_blank", "noopener,noreferrer");
});

void new App(document.getElementById("app")!).start();
