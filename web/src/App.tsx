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
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("agy-theme", dark ? "dark" : "light");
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
      <div className="initial-loading">
        <Logo />
        <Loader2 className="spin" />
      </div>
    );
  if (!auth)
    return (
      <>
        <div className="login-tools">
          <button
            className="button subtle"
            onClick={() => setLang(lang === "zh" ? "en" : "zh")}
          >
            {lang === "zh" ? "EN" : "中文"}
          </button>
          <button
            className="icon-button"
            onClick={() => setDark(!dark)}
            aria-label="Change theme"
          >
            {dark ? <Sun size={20} /> : <Moon size={20} />}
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
