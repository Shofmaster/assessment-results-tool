import {
  EXTENSION_STORE_URL,
  installedExtension,
  isOlder,
  LATEST_EXTENSION,
} from '../../services/cmp/extensionRelease';

/** Shown only when the installed extension is older than the newest one people can get. */
export function ExtensionUpdate({ storeUrl = EXTENSION_STORE_URL }: { storeUrl?: string }) {
  const installed = installedExtension();
  if (!installed || !isOlder(installed.version, LATEST_EXTENSION)) return null;
  return (
    <p role="status" className="text-sm text-amber-200 [.theme-light_&]:text-amber-800">
      Your AeroGap browser extension is out of date
      {installed.version ? ` (${installed.version}; the newest is ${LATEST_EXTENSION})` : ''}.{' '}
      {installed.fromStore ? (
        'Close every browser window and open it again to update.'
      ) : storeUrl ? (
        <>
          Remove it at chrome://extensions, then <StoreLink url={storeUrl} />. That copy updates
          itself.
        </>
      ) : (
        'Get the new folder from whoever set it up, then click the round arrow on its card at chrome://extensions.'
      )}
    </p>
  );
}

/** For someone without the extension. The steps appear once it is in the store. */
export function ExtensionInstall({ storeUrl = EXTENSION_STORE_URL }: { storeUrl?: string }) {
  if (installedExtension()) return null;
  return (
    <div className="text-xs text-white/70">
      <p>
        These open in a new tab. With the AeroGap browser extension, the AeroGap side window opens
        beside your maintenance software too.
      </p>
      {storeUrl ? (
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>
            In Chrome or Edge on a computer, <StoreLink url={storeUrl} />.
          </li>
          <li>Pin it: click the puzzle piece beside the address bar, then the pin.</li>
          <li>Reload this page and open your maintenance software from here.</li>
          <li>On the record you want read, click the AeroGap button in the browser.</li>
        </ol>
      ) : null}
    </div>
  );
}

function StoreLink({ url }: { url: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
      add it from the Chrome Web Store
    </a>
  );
}
