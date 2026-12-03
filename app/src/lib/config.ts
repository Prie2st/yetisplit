export const NETWORK = 'testnet' as const;

export const GRPC_URL = 'https://fullnode.testnet.sui.io:443';

/** Indexed history (events). Full nodes prune old checkpoints, so event search uses GraphQL. */
export const GRAPHQL_URL = 'https://graphql.testnet.sui.io/graphql';

/** YetiSplit Move package on testnet (see move/deployments/testnet.json). */
export const PACKAGE_ID =
  process.env.NEXT_PUBLIC_YETISPLIT_PACKAGE_ID ??
  '0x08640af11f39a058151aa14154dd67019ec217d863baba4494c743cc84d09a95';

export const CLOCK_ID = '0x6';

export const EXPLORER_URL = 'https://suiscan.xyz/testnet';

export type CoinInfo = { type: string; symbol: string; decimals: number };

/** Coins a room can be created in. USDC is Circle's testnet USDC. */
export const COINS: CoinInfo[] = [
  { type: '0x2::sui::SUI', symbol: 'SUI', decimals: 9 },
  {
    type: '0xa1ec7fc00a6f40db9693ad1415d0c193ad3906494428cf252621037bd7117e29::usdc::USDC',
    symbol: 'USDC',
    decimals: 6,
  },
];

export function coinInfo(type: string): CoinInfo {
  const normalized = normalizeType(type);
  return (
    COINS.find((c) => normalizeType(c.type) === normalized) ?? {
      type,
      symbol: type.split('::').pop() ?? 'COIN',
      decimals: 9,
    }
  );
}

/** `0x2::sui::SUI` and `0x000…02::sui::SUI` are the same type. */
export function normalizeType(type: string): string {
  return type.replace(/0x0*([0-9a-fA-F]+)::/g, (_, hex: string) => `0x${hex.toLowerCase()}::`);
}

/** Google sign-in (zkLogin through Enoki) turns on when both are set. */
export const ENOKI_API_KEY = process.env.NEXT_PUBLIC_ENOKI_API_KEY ?? '';
export const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? '';
export const ZKLOGIN_ENABLED = Boolean(ENOKI_API_KEY && GOOGLE_CLIENT_ID);
