'use client';

import { ConnectButton } from '@mysten/dapp-kit-react/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { NETWORK } from '@/lib/config';

const NAV = [
  { href: '/', label: 'Home', match: '/' },
  { href: '/split/new', label: 'Split', match: '/split' },
  { href: '/goal/new', label: 'Goal', match: '/goal' },
  { href: '/budget/new', label: 'Budget', match: '/budget' },
  { href: '/prize', label: 'Prize', match: '/prize' },
];

export function Header() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-20 border-b border-line/70 glass">
      <div className="mx-auto flex h-16 w-full max-w-5xl items-center gap-6 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" width={32} height={32} className="h-8 w-8" />
          <span>YetiSplit</span>
        </Link>
        <nav className="hidden items-center gap-1 text-sm sm:flex">
          {NAV.map((item) => {
            const active = item.match === '/' ? pathname === '/' : pathname.startsWith(item.match);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-lg px-3 py-1.5 transition ${
                  active ? 'bg-ink text-white' : 'text-muted hover:bg-white hover:text-ink'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <span className="hidden rounded-full bg-ice-soft px-2.5 py-1 text-xs font-medium text-ice sm:inline">
            {NETWORK}
          </span>
          <ConnectButton />
        </div>
      </div>
      <nav className="flex gap-1 px-4 pb-2 text-sm sm:hidden">
        {NAV.map((item) => (
          <Link key={item.href} href={item.href} className="rounded-lg px-3 py-1 text-muted hover:text-ink">
            {item.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
