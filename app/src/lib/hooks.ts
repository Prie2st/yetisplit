'use client';

import { useCurrentAccount, useCurrentClient, useDAppKit } from '@mysten/dapp-kit-react';
import type { Transaction } from '@mysten/sui/transactions';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';

/** Current time, refreshed every 30 seconds, for deadline checks during render. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
import { toBase64 } from '@mysten/sui/utils';
import { SPONSORED_GAS, fetchExpenses, fetchMyRooms, fetchRoom, friendlyError } from './yetisplit';

export function useRoom(roomId: string | undefined) {
  const client = useCurrentClient();
  return useQuery({
    queryKey: ['room', roomId],
    queryFn: () => fetchRoom(client, roomId!),
    enabled: Boolean(roomId),
    refetchInterval: 10_000,
  });
}

export function useExpenses(tableId: string | undefined, expenseCount: number | undefined) {
  const client = useCurrentClient();
  return useQuery({
    // expenseCount in the key refetches the list whenever the room changes.
    queryKey: ['expenses', tableId, expenseCount],
    queryFn: () => fetchExpenses(client, tableId!),
    enabled: Boolean(tableId),
  });
}

export function useMyRooms() {
  const client = useCurrentClient();
  const account = useCurrentAccount();
  return useQuery({
    queryKey: ['my-rooms', account?.address],
    queryFn: () => fetchMyRooms(client, account!.address),
    enabled: Boolean(account),
  });
}

export function useBalance(coinType: string | undefined) {
  const client = useCurrentClient();
  const account = useCurrentAccount();
  return useQuery({
    queryKey: ['balance', account?.address, coinType],
    queryFn: async () => {
      const { balance } = await client.getBalance({ owner: account!.address, coinType: coinType! });
      return BigInt(balance.balance);
    },
    enabled: Boolean(account && coinType),
  });
}

/**
 * Signs and executes a transaction with the connected wallet, waits until
 * the node has indexed it, then refreshes every query.
 */
async function sponsorApi<T>(body: object): Promise<T> {
  const res = await fetch('/api/sponsor', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `Sponsorship failed (${res.status})`);
  return json as T;
}

export function useExecute() {
  const dAppKit = useDAppKit();
  const client = useCurrentClient();
  const account = useCurrentAccount();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const execute = useCallback(
    async (label: string, tx: Transaction): Promise<string | null> => {
      setPending(label);
      setError(null);
      try {
        let digest: string;
        if (SPONSORED_GAS && account) {
          // Enoki pays gas: send only the transaction kind, sign the sponsored bytes.
          tx.setSenderIfNotSet(account.address);
          const kind = await tx.build({ client, onlyTransactionKind: true });
          const sponsored = await sponsorApi<{ bytes: string; digest: string }>({
            action: 'create',
            sender: account.address,
            transactionKindBytes: toBase64(kind),
          });
          const { signature } = await dAppKit.signTransaction({ transaction: sponsored.bytes });
          await sponsorApi({ action: 'execute', digest: sponsored.digest, signature });
          const done = await client.waitForTransaction({ digest: sponsored.digest });
          if (done.FailedTransaction) {
            throw new Error(done.FailedTransaction.status.error?.message ?? 'Transaction failed');
          }
          digest = sponsored.digest;
        } else {
          const result = await dAppKit.signAndExecuteTransaction({ transaction: tx });
          if (result.FailedTransaction) {
            throw new Error(result.FailedTransaction.status.error?.message ?? 'Transaction failed');
          }
          digest = result.Transaction.digest;
          await client.waitForTransaction({ digest });
        }
        await queryClient.invalidateQueries();
        return digest;
      } catch (e) {
        setError(friendlyError(e));
        return null;
      } finally {
        setPending(null);
      }
    },
    [dAppKit, client, account, queryClient],
  );

  return { execute, pending, error, clearError: () => setError(null) };
}
