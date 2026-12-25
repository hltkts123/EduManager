/**
 * Copies text to clipboard using the modern Async Clipboard API with a
 * synchronous textarea/execCommand fallback for non-secure or Electron contexts.
 * Throws if copying fails so callers never show a false success toast.
 */
export async function copyTextToClipboard(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  if (typeof document === 'undefined') {
    throw new Error('Không hỗ trợ sao chép trong môi trường hiện tại.');
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(textarea);
  if (!ok) {
    throw new Error('Trình duyệt không cho phép sao chép tự động.');
  }
}
