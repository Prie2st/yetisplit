'use client';

import { useCurrentAccount, useCurrentClient } from '@mysten/dapp-kit-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Card, ConnectGate, ErrorBanner, Field, Input } from '@/components/ui';
import { COINS } from '@/lib/config';
import { isValidAddress } from '@/lib/format';
import { useExecute } from '@/lib/hooks';
import { fetchRoom, rememberRoom, roomIdFromCreate, txAddMembers, txCreateRoom } from '@/lib/yetisplit';

function defaultDeadline(): string {
  const d = new Date(Date.now() + 14 * 24 * 3600 * 1000);
  d.setMinutes(0, 0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function NewSplitPage() {
  return (
    <ConnectGate title="Connect to create a room">
      <NewSplitForm />
    </ConnectGate>
  );
}

function NewSplitForm() {
  const router = useRouter();
  const client = useCurrentClient();
  const account = useCurrentAccount();
  const { execute, pending, error, clearError } = useExecute();
  const [name, setName] = useState('');
  const [coinType, setCoinType] = useState(COINS[0].type);
  const [deadline, setDeadline] = useState(defaultDeadline);
  const [membersText, setMembersText] = useState('');
  const [step, setStep] = useState<'form' | 'members'>('form');
  const [formError, setFormError] = useState<string | null>(null);

  const members = membersText
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const invalid = members.filter((m) => !isValidAddress(m));
  const others = [...new Set(members.map((m) => m.toLowerCase()))].filter(
    (m) => m !== account?.address.toLowerCase(),
  );

  async function submit() {
    setFormError(null);
    if (!name.trim()) return setFormError('Give the room a name.');
    if (invalid.length) return setFormError(`Not a valid address: ${invalid[0]}`);
    const deadlineMs = new Date(deadline).getTime();
    if (!(deadlineMs > Date.now())) return setFormError('Pick a deadline in the future.');

    const digest = await execute('Creating room', txCreateRoom(coinType, name.trim(), deadlineMs));
    if (!digest) return;
    const roomId = await roomIdFromCreate(client, digest);
    rememberRoom(roomId);

    if (others.length > 0) {
      // The room only exists once the first transaction lands, so members are a second signature.
      setStep('members');
      const room = await fetchRoom(client, roomId);
      await execute('Adding members', txAddMembers(room, others));
    }
    router.push(`/split/${roomId}`);
  }

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">New split room</h1>
      <p className="mb-6 text-sm text-muted">
        Log shared costs during a trip or event, then everyone settles in one go.
      </p>
      <Card className="space-y-5">
        <Field label="Room name">
          <Input
            placeholder="Lagos Hackathon Trip"
            value={name}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>

        <Field label="Currency" hint="Everyone pays and is paid in this coin.">
          <div className="grid grid-cols-2 gap-2">
            {COINS.map((c) => (
              <button
                key={c.type}
                type="button"
                onClick={() => setCoinType(c.type)}
                className={`rounded-xl border px-3 py-2.5 text-sm font-medium transition ${
                  coinType === c.type ? 'border-ice bg-ice-soft text-ice' : 'border-line bg-white hover:border-slate-300'
                }`}
              >
                {c.symbol}
              </button>
            ))}
          </div>
        </Field>

        <Field label="Settle-by deadline" hint="Deposits must be in by then, or everyone is refunded.">
          <Input type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
        </Field>

        <Field
          label="Members (optional)"
          hint="Sui addresses, separated by spaces, commas or new lines. You can also add people later, or share the link so they can ask to join."
        >
          <textarea
            value={membersText}
            onChange={(e) => setMembersText(e.target.value)}
            rows={3}
            placeholder="0x…"
            className="num w-full rounded-xl border border-line bg-white px-3 py-2.5 text-xs outline-none focus:border-ice focus:ring-4 focus:ring-ice-soft"
          />
        </Field>

        <ErrorBanner message={formError ?? error} onClose={() => (setFormError(null), clearError())} />

        <Button variant="ice" className="w-full" loading={Boolean(pending)} onClick={submit}>
          {pending ?? (others.length ? `Create room and add ${others.length} member${others.length > 1 ? 's' : ''}` : 'Create room')}
        </Button>
        {step === 'members' && (
          <p className="text-center text-xs text-muted">Room created. Approve the second request to add the members.</p>
        )}
      </Card>
    </div>
  );
}
