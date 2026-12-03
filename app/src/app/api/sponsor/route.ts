/**
 * Gas sponsorship through Enoki. The browser sends the transaction *kind*
 * (no gas data); Enoki adds its own gas payment, the user's wallet signs, and
 * the signed transaction is executed here. Requires ENOKI_PRIVATE_KEY.
 *
 * Only transactions that call the YetiSplit package (plus Sui framework
 * helpers for coins and balances) are sponsored.
 */
import { EnokiClient } from '@mysten/enoki';
import { bcs } from '@mysten/sui/bcs';
import { fromBase64, normalizeSuiAddress } from '@mysten/sui/utils';
import { NETWORK, PACKAGE_ID } from '@/lib/config';

const ALLOWED_PACKAGES = new Set([normalizeSuiAddress(PACKAGE_ID), normalizeSuiAddress('0x2')]);

let enoki: EnokiClient | null = null;

function onlyAllowedCalls(kindBytes: string): boolean {
  try {
    const kind = bcs.TransactionKind.parse(fromBase64(kindBytes));
    if (!kind.ProgrammableTransaction) return false;
    return kind.ProgrammableTransaction.commands.every(
      (c) => !c.MoveCall || ALLOWED_PACKAGES.has(normalizeSuiAddress(c.MoveCall.package)),
    );
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const key = process.env.ENOKI_PRIVATE_KEY;
  if (!key) return Response.json({ error: 'Gas sponsorship is not configured.' }, { status: 503 });
  enoki ??= new EnokiClient({ apiKey: key });

  const body = (await request.json().catch(() => null)) as
    | { action: 'create'; sender: string; transactionKindBytes: string }
    | { action: 'execute'; digest: string; signature: string }
    | null;

  try {
    if (body?.action === 'create') {
      if (!/^0x[0-9a-fA-F]{1,64}$/.test(body.sender ?? '') || typeof body.transactionKindBytes !== 'string') {
        return Response.json({ error: 'Bad request.' }, { status: 400 });
      }
      if (!onlyAllowedCalls(body.transactionKindBytes)) {
        return Response.json({ error: 'Only YetiSplit transactions are sponsored.' }, { status: 403 });
      }
      const res = await enoki.createSponsoredTransaction({
        network: NETWORK,
        transactionKindBytes: body.transactionKindBytes,
        sender: body.sender,
      });
      return Response.json(res);
    }
    if (body?.action === 'execute') {
      if (typeof body.digest !== 'string' || typeof body.signature !== 'string') {
        return Response.json({ error: 'Bad request.' }, { status: 400 });
      }
      const res = await enoki.executeSponsoredTransaction({ digest: body.digest, signature: body.signature });
      return Response.json(res);
    }
    return Response.json({ error: 'Unknown action.' }, { status: 400 });
  } catch (e) {
    console.error('Sponsorship failed', e);
    return Response.json({ error: (e as Error).message || 'Sponsorship failed.' }, { status: 502 });
  }
}
