/**
 * Small script injected into the Kolhapur Setu page. It does not change the website;
 * it only reports two things to the app:
 *  - the page language (<html lang>), so the app's own screens match it;
 *  - whether the Android back button closed an open modal (e.g. the mobile menu,
 *    which already closes on Escape), so back doesn't leave the page underneath.
 */
export const BRIDGE_JS = `
(function () {
  if (window.__ksBridge) return;
  window.__ksBridge = true;
  var post = function (m) {
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(m));
  };
  var sendLang = function () { post({ type: "lang", lang: document.documentElement.lang || "en" }); };
  sendLang();
  new MutationObserver(sendLang).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });

  window.__ksHandleBack = function () {
    var dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
    for (var i = 0; i < dialogs.length; i++) {
      if (!dialogs[i].closest('[aria-hidden="true"]')) {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        post({ type: "back", handled: true });
        return;
      }
    }
    post({ type: "back", handled: false });
  };
})();
true;
`;

export const BACK_JS = `
(window.__ksHandleBack
  ? window.__ksHandleBack()
  : window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ type: "back", handled: false })));
true;
`;

export type BridgeMessage = { type: "lang"; lang: string } | { type: "back"; handled: boolean };

export function parseBridgeMessage(data: string): BridgeMessage | null {
  try {
    const m = JSON.parse(data);
    if (m?.type === "lang" && typeof m.lang === "string") return { type: "lang", lang: m.lang };
    if (m?.type === "back" && typeof m.handled === "boolean") return { type: "back", handled: m.handled };
  } catch {
    // not ours
  }
  return null;
}
