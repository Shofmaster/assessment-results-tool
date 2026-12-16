const FRAME_ID = 'aerogap-print-frame';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Opens the print dialog for a complete HTML document, using a hidden frame.
 *
 * Not a popup: `window.open` with `noopener` always returns null, and the
 * desktop shell denies every new window. The sandbox leaves out
 * `allow-scripts`, so nothing in the document can run inside the app's origin.
 */
export function printHtml(html: string): Promise<void> {
  // The last frame stays until now: some browsers return from print() while
  // the dialog is still reading it.
  document.getElementById(FRAME_ID)?.remove();

  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.id = FRAME_ID;
    frame.title = 'Print';
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    frame.srcdoc = html;
    frame.onload = () => {
      try {
        const target = frame.contentWindow;
        if (!target) throw new Error('no frame window');
        target.focus();
        target.print();
        resolve();
      } catch {
        frame.remove();
        reject(new Error('Could not open the print dialog.'));
      }
    };
    document.body.appendChild(frame);
  });
}
