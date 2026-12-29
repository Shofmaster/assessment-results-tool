// Runs only on AeroGap's own pages, so AeroGap can tell the extension is here,
// which id to send messages to, and whether it is out of date.
{
  const { version, update_url: updates } = chrome.runtime.getManifest();
  const page = document.documentElement.dataset;
  page.aerogapExtension = chrome.runtime.id;
  page.aerogapExtensionVersion = version;
  // Only a copy from a store has an update address; a folder loaded by hand has none.
  if (updates) page.aerogapExtensionFromStore = 'yes';
}
