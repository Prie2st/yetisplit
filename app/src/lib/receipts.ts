'use client';

/**
 * Encrypted receipts: files are encrypted in the browser with Seal under an
 * identity bound to a room or budget, stored on Walrus, and decrypted only
 * by people the on-chain `seal_approve*` functions allow.
 */
import { EncryptedObject, SealClient, SessionKey } from '@mysten/seal';
import type { SuiGrpcClient } from '@mysten/sui/grpc';
import { Transaction } from '@mysten/sui/transactions';
import { fromHex, toHex } from '@mysten/sui/utils';
import { PACKAGE_ID } from './config';

const KEY_SERVERS = [
  // Mysten Labs testnet servers (committee + independent); both must agree to decrypt.
  {
    objectId: '0xb012378c9f3799fb5b1a7083da74a4069e3c3f1c93de0b27212a5799ce1e1e98',
    aggregatorUrl: 'https://seal-aggregator-testnet.mystenlabs.com',
    weight: 1,
  },
  { objectId: '0x73d05d62c18d9374e3ea529e8e0ed6161da1a141a94d3f76ae3fe4e99356db75', weight: 1 },
];
const THRESHOLD = 2;
const AGGREGATOR = 'https://aggregator.walrus-testnet.walrus.space';
export const MAX_RECEIPT_BYTES = 4.5 * 1024 * 1024;

type Client = SuiGrpcClient;

// One SealClient and session key per address: SealClient caches decryption
// keys, so sharing one across accounts would leak access between them.
const sealClients = new Map<string, SealClient>();
const sessionKeys = new Map<string, SessionKey>();

function sealFor(client: Client, address: string) {
  let c = sealClients.get(address);
  if (!c) {
    c = new SealClient({ suiClient: client, serverConfigs: KEY_SERVERS, verifyKeyServers: false });
    sealClients.set(address, c);
  }
  return c;
}

// ===== File wrapping: "YSR1" | u32 header length | JSON header | file bytes =====

const MAGIC = new TextEncoder().encode('YSR1');

function wrap(name: string, type: string, data: Uint8Array): Uint8Array {
  const header = new TextEncoder().encode(JSON.stringify({ name: name.slice(0, 120), type: type.slice(0, 80) }));
  const out = new Uint8Array(4 + 4 + header.length + data.length);
  out.set(MAGIC, 0);
  new DataView(out.buffer).setUint32(4, header.length);
  out.set(header, 8);
  out.set(data, 8 + header.length);
  return out;
}

function unwrap(bytes: Uint8Array): { name: string; type: string; data: Uint8Array } {
  if (bytes.length < 8 || new TextDecoder().decode(bytes.slice(0, 4)) !== 'YSR1') {
    return { name: 'receipt', type: 'application/octet-stream', data: bytes };
  }
  const len = new DataView(bytes.buffer, bytes.byteOffset).getUint32(4);
  const header = JSON.parse(new TextDecoder().decode(bytes.slice(8, 8 + len)));
  return { name: header.name ?? 'receipt', type: header.type ?? 'application/octet-stream', data: bytes.slice(8 + len) };
}

// ===== Encrypt + upload =====

/**
 * Encrypts `file` for everyone the policy of `objectId` (a room or budget)
 * allows, stores it on Walrus, and returns the blob ID to save on-chain.
 */
export async function encryptAndUpload(
  client: Client,
  address: string,
  objectId: string,
  file: File,
  onStep?: (step: string) => void,
): Promise<string> {
  if (file.size > MAX_RECEIPT_BYTES) throw new Error('Receipts can be at most 4.5 MB.');
  onStep?.('Encrypting receipt');
  const data = wrap(file.name, file.type || 'application/octet-stream', new Uint8Array(await file.arrayBuffer()));
  const nonce = crypto.getRandomValues(new Uint8Array(8));
  const id = toHex(new Uint8Array([...fromHex(objectId), ...nonce]));
  const { encryptedObject } = await sealFor(client, address).encrypt({
    threshold: THRESHOLD,
    packageId: PACKAGE_ID,
    id,
    data,
  });

  onStep?.('Storing on Walrus');
  const res = await fetch('/api/walrus', {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: new Blob([encryptedObject as Uint8Array<ArrayBuffer>]),
  });
  const json = (await res.json().catch(() => ({}))) as { blobId?: string; error?: string };
  if (!res.ok || !json.blobId) throw new Error(json.error ?? `Upload failed (${res.status})`);
  return json.blobId;
}

// ===== Fetch + decrypt =====

/** Who is asking, which decides the `seal_approve*` call. */
export type ReceiptAccess =
  | { kind: 'room'; roomId: string; coinType: string }
  | { kind: 'budget-spender'; budgetId: string; coinType: string; passId: string }
  | { kind: 'budget-admin'; budgetId: string; coinType: string; adminCapId: string };

export type DecryptedReceipt = { url: string; name: string; type: string };

const decrypted = new Map<string, DecryptedReceipt>();

export async function fetchAndDecrypt(
  client: Client,
  address: string,
  signPersonalMessage: (message: Uint8Array) => Promise<string>,
  blobId: string,
  access: ReceiptAccess,
): Promise<DecryptedReceipt> {
  const cacheKey = `${address}:${blobId}`;
  const hit = decrypted.get(cacheKey);
  if (hit) return hit;

  const res = await fetch(`${AGGREGATOR}/v1/blobs/${encodeURIComponent(blobId)}`);
  if (!res.ok) throw new Error(`Could not load the receipt from Walrus (${res.status}).`);
  const encrypted = new Uint8Array(await res.arrayBuffer());
  const { id } = EncryptedObject.parse(encrypted);

  let sessionKey = sessionKeys.get(address);
  if (!sessionKey || sessionKey.isExpired()) {
    sessionKey = await SessionKey.create({ address, packageId: PACKAGE_ID, ttlMin: 30, suiClient: client });
    const signature = await signPersonalMessage(sessionKey.getPersonalMessage());
    await sessionKey.setPersonalMessageSignature(signature);
    sessionKeys.set(address, sessionKey);
  }

  const tx = new Transaction();
  const idArg = tx.pure.vector('u8', fromHex(id));
  if (access.kind === 'room') {
    tx.moveCall({
      target: `${PACKAGE_ID}::split::seal_approve`,
      typeArguments: [access.coinType],
      arguments: [idArg, tx.object(access.roomId)],
    });
  } else if (access.kind === 'budget-spender') {
    tx.moveCall({
      target: `${PACKAGE_ID}::budget::seal_approve_spender`,
      typeArguments: [access.coinType],
      arguments: [idArg, tx.object(access.budgetId), tx.object(access.passId)],
    });
  } else {
    tx.moveCall({
      target: `${PACKAGE_ID}::budget::seal_approve_admin`,
      typeArguments: [access.coinType],
      arguments: [idArg, tx.object(access.budgetId), tx.object(access.adminCapId)],
    });
  }
  tx.setSender(address);
  const txBytes = await tx.build({ client, onlyTransactionKind: true });

  let plain: Uint8Array;
  try {
    plain = await sealFor(client, address).decrypt({ data: encrypted, sessionKey, txBytes });
  } catch (e) {
    const msg = (e as Error).message ?? '';
    if (/access/i.test(msg)) throw new Error('You do not have access to this receipt.');
    throw e;
  }
  const file = unwrap(plain);
  const result = {
    url: URL.createObjectURL(new Blob([file.data as Uint8Array<ArrayBuffer>], { type: file.type })),
    name: file.name,
    type: file.type,
  };
  decrypted.set(cacheKey, result);
  return result;
}
