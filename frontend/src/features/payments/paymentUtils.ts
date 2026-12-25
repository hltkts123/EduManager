export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Tiền mặt',
  transfer: 'Chuyển khoản',
  online: 'Thanh toán online',
  momo: 'Ví điện tử / QR Code',
  other: 'Khác',
};

export function mapPaymentMethodLabel(method?: string | null): string {
  if (!method) return 'Khác';
  return PAYMENT_METHOD_LABELS[method] || method;
}
