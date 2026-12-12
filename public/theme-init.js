// Runs before first paint so a dark-theme user never sees a white flash.
// Kept external: the Content-Security-Policy forbids inline scripts.
(function () {
  var theme = "light"
  var prefersDark = !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches)
  try {
    var stored = window.localStorage.getItem("intilschool-theme")
    if (stored === "light" || stored === "dark") theme = stored
    else if (prefersDark) theme = "dark"
  } catch {
    if (prefersDark) theme = "dark"
  }
  var root = document.documentElement
  if (theme === "dark") root.classList.add("dark")
  root.style.colorScheme = theme
  var meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute("content", theme === "dark" ? "#0b111a" : "#06244d")
})()
