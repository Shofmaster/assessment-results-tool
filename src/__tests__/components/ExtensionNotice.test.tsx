import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ExtensionInstall, ExtensionUpdate } from '../../components/cmp/ExtensionNotice';
import { LATEST_EXTENSION } from '../../services/cmp/extensionRelease';

const STORE = 'https://chromewebstore.google.com/detail/example';
const page = document.documentElement.dataset;
const install = (version?: string, fromStore = false) => {
  page.aerogapExtension = 'ext';
  if (version) page.aerogapExtensionVersion = version;
  if (fromStore) page.aerogapExtensionFromStore = 'yes';
};

afterEach(() => {
  delete page.aerogapExtension;
  delete page.aerogapExtensionVersion;
  delete page.aerogapExtensionFromStore;
});

describe('the extension notices', () => {
  it('say nothing about updating when it is missing or current', () => {
    const { container, rerender } = render(<ExtensionUpdate />);
    expect(container.textContent).toBe('');
    install(LATEST_EXTENSION);
    rerender(<ExtensionUpdate key="current" />);
    expect(container.textContent).toBe('');
  });

  it('send a copy loaded by hand to the store once there is one', () => {
    install(); // Before 0.8.0 it gave no version.
    render(<ExtensionUpdate storeUrl="" />);
    expect(screen.getByRole('status').textContent).toMatch(/new folder/);
    render(<ExtensionUpdate storeUrl={STORE} />);
    expect(screen.getByRole('link').getAttribute('href')).toBe(STORE);
  });

  it('tell someone with the store copy to restart the browser', () => {
    install('0.1.0', true);
    render(<ExtensionUpdate storeUrl={STORE} />);
    expect(screen.getByRole('status').textContent).toMatch(/0\.1\.0.*Close every browser window/);
  });

  it('give install steps only when it is in the store and not installed', () => {
    const { rerender, container } = render(<ExtensionInstall storeUrl="" />);
    expect(screen.queryByRole('list')).toBeNull();
    rerender(<ExtensionInstall storeUrl={STORE} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    install(LATEST_EXTENSION);
    rerender(<ExtensionInstall key="installed" storeUrl={STORE} />);
    expect(container.textContent).toBe('');
  });
});
