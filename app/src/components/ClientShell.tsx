'use client';

import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';

// Wallets are detected through `window`, so the whole app renders in the browser only.
const Providers = dynamic(() => import('./Providers').then((m) => m.Providers), {
  ssr: false,
  loading: () => (
    <div className="flex flex-1 items-center justify-center text-sm text-muted">Loading YetiSplit…</div>
  ),
});

export function ClientShell({ children }: { children: ReactNode }) {
  return <Providers>{children}</Providers>;
}
