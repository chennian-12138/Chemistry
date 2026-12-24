import { createAuthClient } from "better-auth/react";
import { emailOTPClient } from "better-auth/client/plugins";
import { useSyncExternalStore } from "react";
export const authClient = createAuthClient({
  /** The base URL of the server (optional if you're using the same domain) */
  baseURL: process.env.NEXT_PUBLIC_BETTER_AUTH_URL,
  fetchOptions: {
    credentials: "include",
  },
  plugins: [emailOTPClient()],
});
export const { signIn, signOut, signUp } = authClient;

const subscribeToHydration = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

export function useSession() {
  const session = authClient.useSession();
  const hydrated = useSyncExternalStore(subscribeToHydration, clientSnapshot, serverSnapshot);
  // A fast session request can finish while a dashboard subtree is still hydrating.
  return hydrated
    ? session
    : { ...session, data: null, error: null, isPending: true, isRefetching: false };
}
