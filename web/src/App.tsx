import { useEffect, useState } from "react";
import { Loader2, Moon, Sun } from "lucide-react";
import { api } from "./api";
import { type Lang, type Translator } from "./context";
import { Logo } from "./components/ui";
import { Login } from "./components/Login";
import { Shell } from "./layout/Shell";

export default function App() {
  const [auth, setAuth] = useState<boolean | null>(null);
  const [lang, setLang] = useState<Lang>(
    (localStorage.getItem("agy-lang") as Lang) || "zh",
  );
  const [dark, setDark] = useState(
    localStorage.getItem("agy-theme") === "dark",
  );
  const t: Translator = (zh, en) => (lang === "zh" ? zh : en);

  useEffect(() => {
    const theme = dark ? "dark" : "light";
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("agy-theme", theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#121418" : "#f6f7f9");
    const statusBar = document.querySelector(
      'meta[name="apple-mobile-web-app-status-bar-style"]',
    );
    if (statusBar)
      statusBar.setAttribute("content", dark ? "black-translucent" : "default");
  }, [dark]);

  useEffect(() => {
    localStorage.setItem("agy-lang", lang);
  }, [lang]);

  useEffect(() => {
    api("/status")
      .then(() => setAuth(true))
      .catch(() => setAuth(false));
    const listener = () => setAuth(false);
    window.addEventListener("unauthorized", listener);
    return () => window.removeEventListener("unauthorized", listener);
  }, []);

  if (auth === null)
    return (
      <div className="boot-screen">
        <Loader2 className="spin" size={18} />
      </div>
    );

  if (!auth)
    return (
      <>
        <div className="login-tools">
          <button
            className="lang-btn"
            onClick={() => setLang(lang === "zh" ? "en" : "zh")}
          >
            {lang === "zh" ? "EN" : "中文"}
          </button>
          <button
            className="icon-button"
            onClick={() => setDark(!dark)}
            aria-label="Change theme"
          >
            {dark ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
        <Login t={t} onLogin={() => setAuth(true)} />
      </>
    );

  return (
    <Shell
      t={t}
      lang={lang}
      setLang={setLang}
      dark={dark}
      setDark={setDark}
      logout={() => setAuth(false)}
    />
  );
}
