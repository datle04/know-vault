/** Reads the { errorCode } the API returns on every handled failure. */
export function errorCodeOf(error: unknown): string | null {
  const code = (error as { response?: { data?: { errorCode?: unknown } } })?.response?.data
    ?.errorCode;
  return typeof code === 'string' ? code : null;
}
