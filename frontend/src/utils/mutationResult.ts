export const requireSuccessfulMutation = <T extends { ok?: boolean; message?: string }>(
  response: T,
  fallbackMessage: string,
): T => {
  if (response?.ok === false) {
    throw new Error(response.message || fallbackMessage);
  }
  return response;
};
