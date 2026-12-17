import { useState, type FormEvent } from 'react';
import { useMutation } from 'convex/react';
import { FiEdit2, FiExternalLink, FiPlus } from 'react-icons/fi';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { cleanShopAppUrl } from '../../../convex/lib/shopAppUrl';
import { useQuery } from '../../hooks/useConvexQueryNoThrow';
import { hasExtension, openShopApp } from '../../services/cmp/launcher';
import { Button, GlassModal, Input, ToggleRow } from '../ui';

type ShopApp = { _id: Id<'shopApps'>; name: string; url: string; beside: boolean };

const host = (url: string) => new URL(url).host.replace(/^www\./, '');

/** One-click access to the systems the shop already uses. */
export default function ShopSoftware({ projectId }: { projectId: string }) {
  const list = useQuery(api.shopApps.list, { projectId: projectId as Id<'projects'> }) as
    | { canManage: boolean; apps: ShopApp[] }
    | undefined;
  const [editing, setEditing] = useState<ShopApp | 'new' | null>(null);
  if (!list) return null;
  const { apps, canManage } = list;

  return (
    <section aria-labelledby="shop-software">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="shop-software" className="font-semibold text-white">
          Your software
        </h2>
        {canManage ? (
          <Button
            variant="ghost"
            size="sm"
            icon={<FiPlus aria-hidden />}
            onClick={() => setEditing('new')}
          >
            Add software
          </Button>
        ) : null}
      </div>

      {apps.length === 0 ? (
        <p className="text-sm text-white/70">
          {canManage
            ? 'Add the systems your shop signs in to, such as your maintenance tracking, records or parts software. Everyone in the shop can then open them from here.'
            : 'No software yet. A company admin or manager can add it.'}
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {apps.map((app) => (
            <li key={app._id} className="glass glass-hover flex items-stretch rounded-2xl">
              <button
                type="button"
                onClick={() => void openShopApp(app)}
                className="min-w-0 flex-1 rounded-2xl p-4 text-left"
              >
                <span className="flex items-center gap-2 font-semibold text-white">
                  <span className="truncate">{app.name}</span>
                  <FiExternalLink className="shrink-0 text-sm text-white/50" aria-hidden />
                </span>
                <span className="block truncate text-xs text-white/70">{host(app.url)}</span>
              </button>
              {canManage ? (
                <button
                  type="button"
                  onClick={() => setEditing(app)}
                  aria-label={`Edit ${app.name}`}
                  className="flex w-11 shrink-0 items-center justify-center rounded-2xl text-white/60 hover:text-white"
                >
                  <FiEdit2 aria-hidden />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {apps.some((a) => a.beside) && !hasExtension() ? (
        <p className="mt-2 text-xs text-white/70">
          These open in a new tab. With the AeroGap browser extension, the AeroGap side window opens
          beside your maintenance software too.
        </p>
      ) : null}

      {editing ? (
        <EditSoftware
          projectId={projectId as Id<'projects'>}
          app={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </section>
  );
}

function EditSoftware({
  projectId,
  app,
  onClose,
}: {
  projectId: Id<'projects'>;
  app: ShopApp | null;
  onClose: () => void;
}) {
  const add = useMutation(api.shopApps.add);
  const update = useMutation(api.shopApps.update);
  const remove = useMutation(api.shopApps.remove);
  const [name, setName] = useState(app?.name ?? '');
  const [url, setUrl] = useState(app?.url ?? '');
  const [beside, setBeside] = useState(app?.beside ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      onClose();
    } catch {
      setError('That was not saved. Check your connection and try again.');
      setBusy(false);
    }
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return setError('Give it a name.');
    if (!cleanShopAppUrl(url))
      return setError('Enter the web address you sign in at, without a user name or password.');
    const values = { projectId, name, url, beside };
    void run(() => (app ? update({ ...values, appId: app._id }) : add(values)));
  };

  return (
    <GlassModal open title={app ? `Edit ${app.name}` : 'Add software'} onClose={onClose}>
      <form onSubmit={save} noValidate className="space-y-4">
        <Input
          label="Name"
          data-autofocus
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Input
          label="Web address"
          inputMode="url"
          placeholder="Paste the address of its sign-in page"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <ToggleRow
          label="Open AeroGap beside it"
          description="For maintenance software, where AeroGap can read the open record and draft entries."
          checked={beside}
          onChange={setBeside}
        />
        <p className="text-xs text-white/70">
          People sign in to it with their own account. AeroGap does not store those passwords.
        </p>
        {error ? (
          <p role="alert" className="text-sm text-amber-200 [.theme-light_&]:text-amber-800">
            {error}
          </p>
        ) : null}
        <div className="flex items-center justify-end gap-2">
          {app ? (
            <Button
              variant="destructive"
              className="mr-auto"
              disabled={busy}
              type="button"
              onClick={() => void run(() => remove({ projectId, appId: app._id }))}
            >
              Remove
            </Button>
          ) : null}
          <Button variant="ghost" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Save
          </Button>
        </div>
      </form>
    </GlassModal>
  );
}
