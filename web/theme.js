// Runs before the page is drawn, so a dark journal never flashes white.
(() => {
  const key = "abendlog.theme";
  const system = matchMedia("(prefers-color-scheme: dark)");
  const choice = () => {
    try { return localStorage.getItem(key) || "light"; } catch { return "light"; }
  };
  function apply() {
    const dark = choice() === "dark" || (choice() === "auto" && system.matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    window.AbendLogApp?.setDark(dark);
    window.dispatchEvent(new Event("themechange"));
  }
  system.addEventListener("change", apply);
  window.abendlogTheme = {
    choice,
    choose(next) {
      try { localStorage.setItem(key, next); } catch { /* The choice then lasts until the next reload. */ }
      apply();
    },
  };
  apply();
})();
