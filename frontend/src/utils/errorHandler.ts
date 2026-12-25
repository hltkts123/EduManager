/**
 * Utility for parsing and standardizing API and validation errors
 * Ensures errors are ALWAYS returned as friendly Vietnamese strings,
 * never "[object Object]" or empty.
 */

export interface ParsedApiError {
  message: string;
  fieldErrors: Record<string, string>;
  status?: number;
}

export const FIELD_LABELS: Record<string, string> = {
  name: 'Tên lớp học',
  mode: 'Hình thức',
  status: 'Trạng thái',
  default_fee: 'Học phí mặc định',
  fee_type: 'Loại học phí',
  expected_sessions_month: 'Số buổi học/tháng',
  start_date: 'Ngày bắt đầu',
  end_date: 'Ngày kết thúc',
  location: 'Địa điểm / Phòng học',
  online_link: 'Link học trực tuyến',
  notes: 'Ghi chú',
  grades: 'Khối lớp',
  subject_ids: 'Môn học',
  teacher_ids: 'Giáo viên',
  student_ids: 'Học sinh của lớp',
};

function translateErrorType(type: string, rawMsg: string): string {
  const lower = (rawMsg || '').toLowerCase();
  const typeLower = (type || '').toLowerCase();

  if (typeLower.includes('float') || typeLower.includes('int') || lower.includes('valid number') || lower.includes('parse string as a number')) {
    return 'phải là số hợp lệ';
  }
  if (typeLower.includes('greater_than_equal') || lower.includes('greater than or equal to 0') || lower.includes('không được là số âm')) {
    return 'không được là số âm';
  }
  if (typeLower.includes('greater_than') || lower.includes('greater than')) {
    return 'phải lớn hơn giá trị quy định';
  }
  if (typeLower.includes('missing') || lower.includes('field required')) {
    return 'không được để trống';
  }
  if (typeLower.includes('string') && lower.includes('empty')) {
    return 'không được để trống';
  }
  if (typeLower.includes('date') || lower.includes('valid date')) {
    return 'phải có định dạng ngày hợp lệ (YYYY-MM-DD)';
  }
  return rawMsg || 'không hợp lệ';
}

export function parseApiError(err: any): ParsedApiError {
  const fieldErrors: Record<string, string> = {};
  let mainMessage = '';
  const status = err?.status || err?.response?.status;

  // 1. Network / fetch error
  if (err instanceof TypeError && (err.message.includes('fetch') || err.message.includes('Network'))) {
    return {
      message: 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra lại kết nối mạng.',
      fieldErrors: {},
      status,
    };
  }

  // 2. Pre-formatted field_errors from backend custom handler
  if (err?.data?.field_errors && typeof err.data.field_errors === 'object') {
    Object.assign(fieldErrors, err.data.field_errors);
  }

  // 3. FastAPI Pydantic detail array: [{ loc: ['body', 'default_fee'], msg: '...', type: '...' }]
  if (Array.isArray(err?.data?.detail)) {
    const messages: string[] = [];
    for (const item of err.data.detail) {
      if (!item) continue;
      const loc = Array.isArray(item.loc) ? item.loc : [];
      let field = '';
      for (let i = loc.length - 1; i >= 0; i--) {
        if (typeof loc[i] === 'string' && loc[i] !== 'body' && loc[i] !== 'query' && loc[i] !== 'path') {
          field = loc[i];
          break;
        }
      }

      const rawMsg = item.msg || '';
      const translated = translateErrorType(item.type || '', rawMsg);
      const label = FIELD_LABELS[field] || field || 'Dữ liệu';
      const cleanFieldMsg = `${label} ${translated}`.trim();

      if (field) {
        fieldErrors[field] = cleanFieldMsg;
      }
      messages.push(cleanFieldMsg);
    }

    if (messages.length > 0) {
      mainMessage = messages.join('; ');
    }
  }

  // 4. FastAPI string or structured object detail: { detail: "..." } or { detail: { code, message } }
  if (!mainMessage && typeof err?.data?.detail === 'string') {
    if (status === 403 && (err.data.detail.toLowerCase().includes('not enough permissions') || err.data.detail.toLowerCase() === 'forbidden')) {
      mainMessage = 'Bạn không có quyền thực hiện thao tác này.';
    } else {
      mainMessage = err.data.detail;
    }
  } else if (!mainMessage && err?.data?.detail && typeof err.data.detail === 'object' && typeof err.data.detail.message === 'string') {
    mainMessage = err.data.detail.message;
  }

  // Starlette's default response for an old/missing route is the English
  // string "Not Found". Keep the original status, but present a consistent
  // Vietnamese message instead of leaking framework wording to users.
  if (status === 404 && mainMessage.trim().toLowerCase() === 'not found') {
    mainMessage = 'Không tìm thấy thông tin yêu cầu (404).';
  }

  // Some reverse proxies/framework handlers return a plain generic English
  // message for a 500 response. Do not expose that implementation wording in
  // the UI; keep the status context and give the user a useful next step.
  if (/^(internal server error|server error|bad gateway|service unavailable|gateway timeout)$/i.test(mainMessage.trim())) {
    const serverStatus = status === 502 || status === 503 || status === 504 ? status : 500;
    mainMessage = `Máy chủ gặp sự cố khi xử lý dữ liệu (${serverStatus}). Vui lòng thử lại sau.`;
  }

  // 5. Backend message string: { message: "..." }
  if (!mainMessage && typeof err?.data?.message === 'string') {
    mainMessage = err.data.message;
  }

  // 6. Object detail: { detail: { message: "..." } }
  if (!mainMessage && err?.data?.detail && typeof err.data.detail === 'object') {
    if (typeof err.data.detail.message === 'string') {
      mainMessage = err.data.detail.message;
    } else if (typeof err.data.detail.detail === 'string') {
      mainMessage = err.data.detail.detail;
    }
  }

  // 7. Error instance message
  if (!mainMessage && typeof err?.message === 'string') {
    if (err.message !== '[object Object]' && !err.message.includes('[object Object]')) {
      mainMessage = err.message;
    }
  }

  // 8. Map message to fieldErrors if it mentions specific entities
  if (mainMessage) {
    const lower = mainMessage.toLowerCase();
    if ((lower.includes('giáo viên') || lower.includes('teacher')) && !fieldErrors.teacher_ids) {
      fieldErrors.teacher_ids = mainMessage;
    } else if ((lower.includes('học sinh') || lower.includes('student')) && !fieldErrors.student_ids) {
      fieldErrors.student_ids = mainMessage;
    } else if ((lower.includes('tên lớp') || lower.includes('tên lớp học')) && !fieldErrors.name) {
      fieldErrors.name = mainMessage;
    } else if (lower.includes('học phí') && !fieldErrors.default_fee) {
      fieldErrors.default_fee = mainMessage;
    } else if ((lower.includes('số buổi') || lower.includes('buổi học')) && !fieldErrors.expected_sessions_month) {
      fieldErrors.expected_sessions_month = mainMessage;
    } else if ((lower.includes('môn học') || lower.includes('subject')) && !fieldErrors.subject_ids) {
      fieldErrors.subject_ids = mainMessage;
    }
  }

  // 9. Fallback if still empty or corrupted
  if (!mainMessage || mainMessage === '[object Object]' || mainMessage.includes('[object Object]')) {
    if (status === 403) {
      mainMessage = 'Bạn không có quyền thực hiện thao tác này.';
    } else if (status === 404) {
      mainMessage = 'Không tìm thấy thông tin yêu cầu (404).';
    } else if (status === 400 || status === 422) {
      mainMessage = 'Dữ liệu nhập vào không hợp lệ. Vui lòng kiểm tra lại.';
    } else if (status === 413) {
      mainMessage = 'File vượt quá dung lượng tối đa 10 MB.';
    } else if (status === 500) {
      mainMessage = 'Máy chủ gặp sự cố khi xử lý dữ liệu (500). Vui lòng thử lại sau.';
    } else {
      mainMessage = 'Đã xảy ra lỗi khi thực hiện thao tác. Vui lòng thử lại.';
    }
  }

  return {
    message: mainMessage,
    fieldErrors,
    status,
  };
}
