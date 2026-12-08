// Login intro: the real login wordmark starts centred over an ink overlay, assembles, then docks.
// A parser-run script starts it before first paint; all motion is CSS (globals.css), so it ends
// on its own even if no further script runs. Without the script the login simply renders.

export const INTRO_KEY = "slotsync-intro";

const SCRIPT = `(function () {
  var root = document.currentScript.parentElement;
  try {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || sessionStorage.getItem("${INTRO_KEY}")) return;
    sessionStorage.setItem("${INTRO_KEY}", "1");
    var logo = root.querySelector("[data-intro-logo]"), box = logo.getBoundingClientRect();
    var scale = Math.min(3.6, innerWidth * 0.72 / box.width);
    logo.style.setProperty("--dx", innerWidth / 2 - box.left - box.width / 2 + "px");
    logo.style.setProperty("--dy", innerHeight / 2 - box.top - box.height / 2 + "px");
    logo.style.setProperty("--s", scale);
    logo.style.setProperty("--far", -(innerWidth / 2 / scale + 40) + "px");
    root.setAttribute("data-intro", "");
    var events = ["keydown", "pointerdown", "resize"];
    var width = innerWidth;
    function end(e) {
      // Phone address bars resize the height only; the docking offsets stay valid.
      if (e && e.type === "resize" && innerWidth === width) return;
      root.removeAttribute("data-intro");
      events.forEach(function (e) { removeEventListener(e, end, true); });
    }
    events.forEach(function (e) { addEventListener(e, end, true); });
    setTimeout(end, 2400);
  } catch (e) {
    root.removeAttribute("data-intro");
  }
})();`;

/** Place as the last child of the element that contains `[data-intro-logo]`. */
export function Intro() {
  return (
    <>
      <div className="intro-veil" aria-hidden />
      {/* Server-only execution: the client copy is inert, so React never re-runs it. */}
      <script type={typeof window === "undefined" ? undefined : "text/plain"} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: SCRIPT }} />
    </>
  );
}
