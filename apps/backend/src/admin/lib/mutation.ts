import { FetchError } from "@medusajs/js-sdk"
import {
  onlineManager,
  useMutation,
  type UseMutationOptions,
  type UseMutationResult,
} from "@tanstack/react-query"

// Every Admin action's save goes through this mutation (ADR 0113): the facts form's Save now, and
// each later Admin action. React Query's own default pauses a mutation pressed with no connection
// and sends it once the connection returns, when nobody is waiting for it. This one never pauses:
// a press with no connection fails at once with the one offline message and sends nothing, then or
// later, and every other answer reaches the action as before. The dashboard's own QueryClient,
// which Medusa's own mutations share, stays as Medusa sets it.

/** What a custom Admin action says when it is pressed with no connection. */
export const OFFLINE_MESSAGE =
  "You're offline, so nothing was sent. Try again once you're back online."

/**
 * A custom action's mutation options: React Query's, with its request as `mutationFn`. The request
 * takes only what was pressed, not React Query's context, so it is called with exactly that.
 */
export type AdminMutationOptions<TData, TVariables, TContext> = Omit<
  UseMutationOptions<TData, Error, TVariables, TContext>,
  "mutationFn" | "networkMode"
> &
  Readonly<{ mutationFn: (variables: TVariables) => Promise<TData> }>

/** The options a custom action's mutation runs with: never paused, and refused offline before anything is sent. */
export function adminMutation<TData, TVariables = void, TContext = unknown>(
  options: AdminMutationOptions<TData, TVariables, TContext>
): UseMutationOptions<TData, Error, TVariables, TContext> {
  const { mutationFn } = options
  return {
    ...options,
    networkMode: "always",
    mutationFn: (variables) =>
      onlineManager.isOnline() ? mutationFn(variables) : Promise.reject(new Error(OFFLINE_MESSAGE)),
  }
}

/** `useMutation` for every custom Admin action. */
export function useAdminMutation<TData, TVariables = void, TContext = unknown>(
  options: AdminMutationOptions<TData, TVariables, TContext>
): UseMutationResult<TData, Error, TVariables, TContext> {
  return useMutation(adminMutation(options))
}

/** What a custom Admin action says once the operator's session is over: Medusa says "Unauthorized". */
const SIGNED_OUT_MESSAGE =
  "Your sign-in to Admin has ended. Sign in again in another tab, then try again here."

/**
 * Why a custom action failed: the route's own sentence, the offline message, or that the sign-in has
 * ended, which another tab mends for this one, so nothing typed here is lost. Any other failure
 * says nothing the operator can read, such as an answer with no JSON while the backend restarts,
 * whose status has no words over HTTP/2, or a lost connection. Then it is `otherwise`, the action's
 * own sentence.
 */
export function reasonOf(error: Error, otherwise: string): string {
  if (error instanceof FetchError && error.status === 401) return SIGNED_OUT_MESSAGE
  const said =
    error instanceof FetchError
      ? error.message !== (error.statusText ?? "")
      : error.message === OFFLINE_MESSAGE
  return said ? error.message : otherwise
}
