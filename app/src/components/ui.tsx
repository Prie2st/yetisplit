'use client';

import { useCurrentAccount } from '@mysten/dapp-kit-react';
import { ConnectButton } from '@mysten/dapp-kit-react/ui';
import { useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { EXPLORER_URL, coinInfo } from '@/lib/config';
import { formatAmount, shortAddress } from '@/lib/format';
import { useNames } from '@/lib/names';

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <section className={`glass rounded-2xl border border-white/80 p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04),0_8px_24px_rgb(15_23_42/0.04)] ${className}`}>
      {children}
    </section>
  );
}

export function CardTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">{children}</h2>
      {aside}
    </div>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'ice';
  loading?: boolean;
};

export function Button({ variant = 'primary', loading, className = '', children, disabled, ...rest }: ButtonProps) {
  const styles = {
    primary: 'bg-ink text-white hover:bg-slate-800',
    ice: 'bg-ice text-white hover:bg-sky-600 shadow-[0_6px_20px_rgb(14_165_233/0.35)]',
    secondary: 'bg-white text-ink border border-line hover:border-slate-300',
    ghost: 'text-muted hover:text-ink hover:bg-white',
    danger: 'bg-white text-owe border border-rose-200 hover:bg-rose-50',
  }[variant];
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${className}`}
    >
      {loading && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Input({ className = '', ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...rest}
      className={`w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm outline-none transition placeholder:text-slate-400 focus:border-ice focus:ring-4 focus:ring-ice-soft ${className}`}
    />
  );
}

/** Coin amount in tabular monospace, e.g. `45.00 SUI`. */
export function Amount({
  units,
  coinType,
  signed,
  className = '',
}: {
  units: bigint;
  coinType: string;
  signed?: boolean;
  className?: string;
}) {
  const { decimals, symbol } = coinInfo(coinType);
  const color = signed ? (units > 0n ? 'text-gain' : units < 0n ? 'text-owe' : 'text-muted') : '';
  const sign = signed && units > 0n ? '+' : '';
  return (
    <span className={`num ${color} ${className}`}>
      {sign}
      {formatAmount(units, decimals)} <span className="text-muted">{symbol}</span>
    </span>
  );
}

/** Short address with a copy button; shows "You" for the connected account. */
export function Addr({ address, name: nameProp }: { address: string; name?: string }) {
  const account = useCurrentAccount();
  const { nameOf } = useNames();
  const name = nameProp ?? nameOf(address);
  const [copied, setCopied] = useState(false);
  const isMe = account?.address.toLowerCase() === address.toLowerCase();
  return (
    <button
      type="button"
      title={address}
      onClick={() => {
        void navigator.clipboard.writeText(address);
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
      className="inline-flex items-center gap-1.5 rounded-md text-left hover:text-ice"
    >
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-ice-soft text-[10px] font-semibold text-ice">
        {(name ?? address.slice(2, 4)).slice(0, 2).toUpperCase()}
      </span>
      <span className="num text-sm">{copied ? 'Copied' : isMe ? 'You' : (name ?? shortAddress(address))}</span>
    </button>
  );
}

export function StatusPill({ label, tone }: { label: string; tone: 'open' | 'locked' | 'settled' | 'closed' }) {
  const styles = {
    open: 'bg-ice-soft text-ice',
    locked: 'bg-amber-50 text-amber-700',
    settled: 'bg-emerald-50 text-gain',
    closed: 'bg-slate-100 text-muted',
  }[tone];
  return <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${styles}`}>{label}</span>;
}

export function ErrorBanner({ message, onClose }: { message: string | null; onClose?: () => void }) {
  if (!message) return null;
  return (
    <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-owe">
      <span className="flex-1">{message}</span>
      {onClose && (
        <button onClick={onClose} className="text-rose-400 hover:text-owe" aria-label="Dismiss">
          ✕
        </button>
      )}
    </div>
  );
}

export function TxLink({ digest }: { digest: string }) {
  return (
    <a href={`${EXPLORER_URL}/tx/${digest}`} target="_blank" rel="noreferrer" className="num text-xs text-ice hover:underline">
      {shortAddress(digest)} ↗
    </a>
  );
}

export function ObjectLink({ id, children }: { id: string; children?: ReactNode }) {
  return (
    <a href={`${EXPLORER_URL}/object/${id}`} target="_blank" rel="noreferrer" className="num text-xs text-muted hover:text-ice">
      {children ?? shortAddress(id)} ↗
    </a>
  );
}

/** Renders children only when a wallet is connected. */
export function ConnectGate({ children, title }: { children: ReactNode; title?: string }) {
  const account = useCurrentAccount();
  if (account) return <>{children}</>;
  return (
    <Card className="mx-auto max-w-md text-center">
      <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-ink text-xl text-white">❄</div>
      <h1 className="mb-2 text-lg font-semibold">{title ?? 'Connect to continue'}</h1>
      <p className="mb-5 text-sm text-muted">
        Connect a Sui wallet (or sign in with Google, when enabled) to create and settle rooms on testnet.
      </p>
      <div className="flex justify-center">
        <ConnectButton />
      </div>
    </Card>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1 text-sm text-muted">{children}</div>}
    </div>
  );
}
