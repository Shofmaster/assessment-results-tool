import type { ReactNode } from 'react';

export function Problem({ children }: { children: ReactNode }) {
  return children ? (
    <p role="alert" className="text-sm text-rose-300 [.theme-light_&]:text-rose-700">
      {children}
    </p>
  ) : null;
}

export function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm font-semibold text-white">
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}
