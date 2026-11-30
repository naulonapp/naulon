/* global Zotero, Services, Components, ChromeUtils, Cc, Ci */
// Zotero calls these on install, start, window open and close, and shutdown. The plugin's code is an
// ES module under chrome://naulon/content/, registered here so it can be imported by URL.
var chromeHandle;
var Naulon;

function install() {}

async function startup({ id, version, rootURI }) {
  const aomStartup = Cc["@mozilla.org/addons/addon-manager-startup;1"].getService(Ci.amIAddonManagerStartup);
  chromeHandle = aomStartup.registerChrome(Services.io.newURI(rootURI + "manifest.json"), [["content", "naulon", "content/"]]);
  Naulon = ChromeUtils.importESModule("chrome://naulon/content/plugin.mjs");
  await Naulon.startup({ id, version, rootURI, Zotero, Services, Components });
}

function onMainWindowLoad({ window }) {
  Naulon?.onMainWindowLoad(window);
}

function onMainWindowUnload({ window }) {
  Naulon?.onMainWindowUnload(window);
}

function shutdown() {
  Naulon?.shutdown();
  Naulon = undefined;
  chromeHandle?.destruct();
  chromeHandle = undefined;
}

function uninstall() {}
