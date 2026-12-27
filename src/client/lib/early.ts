// The answers public/early.js asked for while the app's code was still loading (SPEC-platform §8.7).
// Each is used once, by the first request for the same address. Whatever isn't used when the app
// finds that nobody is signed in is forgotten, so nobody ever sees an answer meant for someone else.

declare global {
  interface Window {
    erpEarly?: Record<string, Promise<Response>>;
  }
}

/** The early answer for an address, if there is one. It's gone after that. */
export function takeEarly(url: string): Promise<Response> | undefined {
  const early = typeof window === 'undefined' ? undefined : window.erpEarly;
  const answer = early?.[url];
  if (answer !== undefined) delete early?.[url];
  return answer;
}

export function forgetEarly(): void {
  if (typeof window !== 'undefined') delete window.erpEarly;
}
