'use client';

import { useCurrentAccount, useCurrentClient } from '@mysten/dapp-kit-react';
import { useEffect, useRef, useState } from 'react';
import { ReceiptViewer } from '@/components/Receipt';
import { Button, ErrorBanner } from '@/components/ui';
import { NETWORK, coinInfo } from '@/lib/config';
import { formatAmount, shortAddress } from '@/lib/format';
import { useExecute } from '@/lib/hooks';
import { useNames } from '@/lib/names';
import { encryptAndUpload } from '@/lib/receipts';
import { txSetSettlementReceipt, type RoomData } from '@/lib/yetisplit';

const W = 1200;
const H = 675;

type Row = { who: string; amount: string };

function draw(canvas: HTMLCanvasElement, room: RoomData, paidIn: Row[], paidOut: Row[]) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const font = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
  const mono = getComputedStyle(document.documentElement).getPropertyValue('--font-geist-mono') || 'ui-monospace, monospace';
  const { symbol, decimals } = coinInfo(room.coinType);

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0f172a');
  bg.addColorStop(1, '#0b2540');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W - 120, 80, 10, W - 120, 80, 420);
  glow.addColorStop(0, 'rgba(14,165,233,0.45)');
  glow.addColorStop(1, 'rgba(14,165,233,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = '#7dd3fc';
  ctx.font = `600 22px ${font}`;
  ctx.fillText('YETISPLIT · SETTLED ON SUI', 72, 92);

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 64px ${font}`;
  ctx.fillText('Ice split. ❄', 72, 172);
  ctx.font = `500 34px ${font}`;
  ctx.fillStyle = '#cbd5e1';
  const name = room.name.length > 42 ? `${room.name.slice(0, 41)}…` : room.name;
  ctx.fillText(name, 72, 224);

  ctx.fillStyle = '#ffffff';
  ctx.font = `600 52px ${mono}`;
  ctx.fillText(`${formatAmount(room.totalDue, decimals)} ${symbol}`, 72, 310);
  ctx.font = `400 22px ${font}`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(`paid out to ${paidOut.length} ${paidOut.length === 1 ? 'person' : 'people'} in one transaction · ${room.members.length} members`, 72, 346);

  const col = (title: string, rows: Row[], x: number, color: string) => {
    ctx.fillStyle = '#64748b';
    ctx.font = `600 18px ${font}`;
    ctx.fillText(title, x, 412);
    rows.slice(0, 5).forEach((r, i) => {
      const y = 456 + i * 38;
      ctx.fillStyle = '#e2e8f0';
      ctx.font = `500 22px ${font}`;
      ctx.fillText(r.who, x, y);
      ctx.fillStyle = color;
      ctx.font = `500 22px ${mono}`;
      const w = ctx.measureText(r.amount).width;
      ctx.fillText(r.amount, x + 470 - w, y);
    });
    if (rows.length > 5) {
      ctx.fillStyle = '#64748b';
      ctx.font = `400 18px ${font}`;
      ctx.fillText(`+${rows.length - 5} more`, x, 456 + 5 * 38);
    }
  };
  col('PAID IN', paidIn, 72, '#fda4af');
  col('PAID OUT', paidOut, 640, '#6ee7b7');

  ctx.fillStyle = '#475569';
  ctx.font = `400 18px ${mono}`;
  ctx.fillText(`${NETWORK} · room ${shortAddress(room.id)}`, 72, H - 40);
}

export function SettledActions({ room }: { room: RoomData }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const client = useCurrentClient();
  const account = useCurrentAccount();
  const { nameOf } = useNames();
  const { execute, pending, error, clearError } = useExecute();
  const [copied, setCopied] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const { decimals, symbol } = coinInfo(room.coinType);

  const label = (a: string) => nameOf(a) ?? shortAddress(a);
  const paidIn = room.members.filter((m) => m.net < 0n).map((m) => ({ who: label(m.address), amount: `${formatAmount(-m.net, decimals)} ${symbol}` }));
  const paidOut = room.members.filter((m) => m.net > 0n).map((m) => ({ who: label(m.address), amount: `${formatAmount(m.net, decimals)} ${symbol}` }));
  const summary = [
    `❄ "${room.name}" is settled on Sui with YetiSplit.`,
    `${formatAmount(room.totalDue, decimals)} ${symbol} paid out in one transaction.`,
    ...paidOut.map((r) => `→ ${r.who}: ${r.amount}`),
  ].join('\n');

  useEffect(() => {
    if (canvasRef.current) draw(canvasRef.current, room, paidIn, paidOut);
  });

  async function saveReceipt() {
    if (!account) return;
    setSaveError(null);
    const json = {
      app: 'YetiSplit',
      network: NETWORK,
      roomId: room.id,
      name: room.name,
      coinType: room.coinType,
      totalSettled: room.totalDue.toString(),
      members: room.members.map((m) => ({
        address: m.address,
        paid: m.paid.toString(),
        owed: m.owed.toString(),
        net: m.net.toString(),
      })),
      savedAt: new Date().toISOString(),
    };
    const file = new File([JSON.stringify(json, null, 2)], `yetisplit-${room.id.slice(2, 10)}-settlement.json`, {
      type: 'application/json',
    });
    try {
      const blob = await encryptAndUpload(client, account.address, room.id, file, setStep);
      setStep(null);
      await execute('Recording receipt', txSetSettlementReceipt(room, blob));
    } catch (e) {
      setStep(null);
      setSaveError((e as Error).message);
    }
  }

  return (
    <div className="mt-6 space-y-3 text-left">
      <canvas ref={canvasRef} width={W} height={H} className="w-full rounded-2xl shadow-lg" aria-label="Settlement card" />
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          variant="primary"
          onClick={() => {
            const a = document.createElement('a');
            a.href = canvasRef.current!.toDataURL('image/png');
            a.download = `yetisplit-${room.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`;
            a.click();
          }}
        >
          Download card
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            void navigator.clipboard.writeText(summary);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? 'Copied ✓' : 'Copy summary'}
        </Button>
        <a
          href={`https://x.com/intent/post?text=${encodeURIComponent(`${summary}\n\nBuilt on @SuiNetwork for #CLAYHackathon`)}`}
          target="_blank"
          rel="noreferrer"
        >
          <Button variant="secondary">Share on X</Button>
        </a>
      </div>
      <div className="rounded-xl border border-line bg-white p-3 text-sm">
        {room.settlementBlob ? (
          <>
            <p className="font-medium">🔒 Settlement receipt stored on Walrus</p>
            <p className="text-xs text-muted">Encrypted for room members. Its blob ID is recorded on the room.</p>
            <ReceiptViewer blobId={room.settlementBlob} access={{ kind: 'room', roomId: room.id, coinType: room.coinType }} />
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <p className="flex-1 text-xs text-muted">
              Save a tamper-proof settlement record on Walrus, encrypted so only members can read it.
            </p>
            <Button variant="secondary" loading={Boolean(step || pending)} onClick={saveReceipt}>
              {step ?? pending ?? 'Save receipt to Walrus'}
            </Button>
          </div>
        )}
        <div className="mt-2">
          <ErrorBanner message={saveError ?? error} onClose={() => (setSaveError(null), clearError())} />
        </div>
      </div>
    </div>
  );
}
