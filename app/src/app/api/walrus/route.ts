/**
 * Stores an encrypted receipt on Walrus, paid for by a server-side testnet
 * wallet (WALRUS_UPLOADER_SECRET_KEY). Only accepts Seal ciphertexts made
 * for the YetiSplit package, so the endpoint cannot be used as free storage.
 */
import { EncryptedObject } from '@mysten/seal';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { normalizeSuiAddress } from '@mysten/sui/utils';
import { walrus } from '@mysten/walrus';
import { GRPC_URL, NETWORK, PACKAGE_ID } from '@/lib/config';

const MAX_BYTES = 5 * 1024 * 1024;
const EPOCHS = 10;

let client: ReturnType<typeof makeClient> | null = null;
function makeClient() {
  return new SuiGrpcClient({ network: NETWORK, baseUrl: GRPC_URL }).$extend(
    walrus({
      uploadRelay: {
        host: 'https://upload-relay.testnet.walrus.space',
        sendTip: { max: 1_000_000 },
      },
    }),
  );
}

export async function POST(request: Request) {
  const secret = process.env.WALRUS_UPLOADER_SECRET_KEY;
  if (!secret) {
    return Response.json({ error: 'Receipt storage is not configured on this server.' }, { status: 503 });
  }

  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > MAX_BYTES) return Response.json({ error: 'Receipts can be at most 5 MB.' }, { status: 413 });
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_BYTES) {
    return Response.json({ error: 'Receipts can be at most 5 MB.' }, { status: 413 });
  }

  try {
    const parsed = EncryptedObject.parse(bytes);
    if (normalizeSuiAddress(parsed.packageId) !== normalizeSuiAddress(PACKAGE_ID)) throw new Error('wrong package');
  } catch {
    return Response.json({ error: 'Only YetiSplit encrypted receipts can be stored.' }, { status: 400 });
  }

  try {
    client ??= makeClient();
    const signer = Ed25519Keypair.fromSecretKey(secret);
    const { blobId } = await client.walrus.writeBlob({ blob: bytes, epochs: EPOCHS, deletable: false, signer });
    return Response.json({ blobId });
  } catch (e) {
    console.error('Walrus upload failed', e);
    return Response.json({ error: 'Walrus upload failed. Try again in a moment.' }, { status: 502 });
  }
}
