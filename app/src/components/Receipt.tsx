'use client';

import { useCurrentAccount, useCurrentClient, useDAppKit } from '@mysten/dapp-kit-react';
import { useState } from 'react';
import { MAX_RECEIPT_BYTES, fetchAndDecrypt, type DecryptedReceipt, type ReceiptAccess } from '@/lib/receipts';

/** File picker for an optional receipt (image or PDF). */
export function ReceiptPicker({ file, onChange }: { file: File | null; onChange: (f: File | null) => void }) {
  const tooBig = file && file.size > MAX_RECEIPT_BYTES;
  return (
    <div>
      <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-line bg-white px-3 py-2.5 text-sm transition hover:border-ice">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-frost">🔒</span>
        <span className="min-w-0 flex-1">
          {file ? (
            <span className="block truncate font-medium">{file.name}</span>
          ) : (
            <span className="text-muted">Attach a receipt (optional)</span>
          )}
          <span className="block text-xs text-muted">Encrypted with Seal, stored on Walrus. Only members can open it.</span>
        </span>
        {file && (
          <button
            type="button"
            className="text-xs text-muted hover:text-owe"
            onClick={(e) => {
              e.preventDefault();
              onChange(null);
            }}
          >
            Remove
          </button>
        )}
        <input
          type="file"
          accept="image/*,application/pdf"
          className="hidden"
          onChange={(e) => onChange(e.target.files?.[0] ?? null)}
        />
      </label>
      {tooBig && <p className="mt-1 text-xs text-owe">Receipts can be at most 4.5 MB.</p>}
    </div>
  );
}

/** Decrypts and shows a receipt on demand. */
export function ReceiptViewer({ blobId, access }: { blobId: string; access: ReceiptAccess }) {
  const client = useCurrentClient();
  const account = useCurrentAccount();
  const dAppKit = useDAppKit();
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<DecryptedReceipt | null>(null);

  async function open() {
    if (!account) return;
    setState('loading');
    setError(null);
    try {
      const r = await fetchAndDecrypt(
        client,
        account.address,
        async (message) => (await dAppKit.signPersonalMessage({ message })).signature,
        blobId,
        access,
      );
      setReceipt(r);
      setState('idle');
    } catch (e) {
      setError((e as Error).message);
      setState('error');
    }
  }

  if (receipt) {
    return (
      <div className="mt-3 overflow-hidden rounded-xl border border-line bg-frost">
        {receipt.type.startsWith('image/') ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={receipt.url} alt={receipt.name} className="max-h-96 w-full object-contain" />
        ) : (
          <div className="px-3 py-4 text-sm">📄 {receipt.name}</div>
        )}
        <div className="flex items-center justify-between border-t border-line bg-white px-3 py-2 text-xs">
          <span className="num truncate text-muted" title={blobId}>
            Walrus blob {blobId.slice(0, 12)}…
          </span>
          <a href={receipt.url} download={receipt.name} className="text-ice hover:underline">
            Download
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={open}
        disabled={state === 'loading'}
        className="inline-flex items-center gap-1.5 rounded-lg bg-frost px-2.5 py-1.5 text-xs font-medium text-ice transition hover:bg-ice-soft disabled:opacity-60"
      >
        {state === 'loading' ? 'Decrypting…' : '🔒 View receipt'}
      </button>
      {error && <p className="mt-1 text-xs text-owe">{error}</p>}
    </div>
  );
}
