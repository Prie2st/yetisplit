import { createDAppKit } from '@mysten/dapp-kit-react';
import { enokiWalletsInitializer } from '@mysten/enoki';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { ENOKI_API_KEY, GOOGLE_CLIENT_ID, GRPC_URL, NETWORK, ZKLOGIN_ENABLED } from './config';

function create() {
  return createDAppKit({
    networks: [NETWORK],
    createClient: (network) => new SuiGrpcClient({ network, baseUrl: GRPC_URL }),
    // Throwaway in-browser wallet for local testing only; never in production builds.
    enableBurnerWallet: process.env.NODE_ENV === 'development',
    walletInitializers: ZKLOGIN_ENABLED
      ? [
          enokiWalletsInitializer({
            apiKey: ENOKI_API_KEY,
            providers: { google: { clientId: GOOGLE_CLIENT_ID } },
          }),
        ]
      : [],
  });
}

// One instance per page: hot reloads in development would otherwise register
// every wallet again and list it several times.
const globalForDAppKit = globalThis as unknown as { __yetisplitDAppKit?: ReturnType<typeof create> };
export const dAppKit = (globalForDAppKit.__yetisplitDAppKit ??= create());

declare module '@mysten/dapp-kit-react' {
  interface Register {
    dAppKit: typeof dAppKit;
  }
}
