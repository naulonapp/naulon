/* global ChromeUtils, document, Zotero */
// The settings pane: whether Zotero is connected to naulon, and the buttons to connect, disconnect,
// and open naulon's list of connected apps (where checks are allowed and where an app is revoked).
//
// Zotero runs this script before it inserts the pane's markup, then sends each top-level element of
// the pane a `load` event that does not bubble; a capturing listener on the document sees it.
document.addEventListener("load", (event) => {
  if (event.target?.id === "naulon-prefs") init();
}, true);

function init() {
  const Naulon = ChromeUtils.importESModule("chrome://naulon/content/plugin.mjs");
  const $ = (id) => document.getElementById(id);
  const statusEl = $("naulon-prefs-status");

  async function paint() {
    const s = await Naulon.status();
    document.l10n.setAttributes(statusEl, s.connected ? "naulon-prefs-connected" : "naulon-prefs-not-connected", { origin: new URL(s.portal).host });
    $("naulon-prefs-connect").hidden = s.connected;
    $("naulon-prefs-disconnect").hidden = !s.connected;
  }

  $("naulon-prefs-connect").addEventListener("click", async () => {
    try {
      await Naulon.connect();
      document.l10n.setAttributes(statusEl, "naulon-connecting");
    } catch (err) {
      document.l10n.setAttributes(statusEl, String(err?.message) === "server_off" ? "naulon-server-off" : "naulon-refused-offline");
    }
  });
  $("naulon-prefs-disconnect").addEventListener("click", async () => {
    await Naulon.disconnect();
    await paint();
  });
  $("naulon-prefs-apps").addEventListener("click", async () => {
    Zotero.launchURL(`${(await Naulon.status()).portal}/connected-apps`);
  });
  paint();
}
