import React, { useEffect, useId, useState } from 'react';
import { X, Edit2, AlertCircle } from 'lucide-react';
import { api } from '../../../api/client';
import { Modal } from '../../../components/Modal';

export interface BulkEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedIds: number[];
  onSuccess: () => void;
}

const DEFAULT_FIELDS = {
  mode: false,
  location: false,
  status: false,
  start_time: false,
  end_time: false,
};

const DEFAULT_FORM = {
  mode: 'offline',
  location: '',
  status: 'scheduled',
  start_time: '17:30',
  end_time: '19:00',
};

export const BulkEditModal: React.FC<BulkEditModalProps> = ({
  isOpen,
  onClose,
  selectedIds,
  onSuccess,
}) => {
  const titleId = useId();
  const idPrefix = useId();
  const [fieldsToUpdate, setFieldsToUpdate] = useState(DEFAULT_FIELDS);
  const [formData, setFormData] = useState(DEFAULT_FORM);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setFieldsToUpdate(DEFAULT_FIELDS);
      setFormData(DEFAULT_FORM);
      setError('');
      setLoading(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCheckboxChange = (field: keyof typeof fieldsToUpdate) => {
    setFieldsToUpdate((prev) => ({ ...prev, [field]: !prev[field] }));
    setError('');
  };

  const handleSave = async () => {
    if (loading) return;
    setError('');

    const payload: Record<string, unknown> = {};
    if (fieldsToUpdate.mode) payload.mode = formData.mode;
    if (fieldsToUpdate.location) payload.location = formData.location;
    if (fieldsToUpdate.status) payload.status = formData.status;
    if (fieldsToUpdate.start_time) payload.start_time = formData.start_time;
    if (fieldsToUpdate.end_time) payload.end_time = formData.end_time;

    if (Object.keys(payload).length === 0) {
      setError('Vui lòng chọn ít nhất một trường để cập nhật.');
      return;
    }

    if (fieldsToUpdate.start_time && fieldsToUpdate.end_time && formData.end_time <= formData.start_time) {
      setError('Giờ kết thúc phải sau giờ bắt đầu.');
      return;
    }

    try {
      setLoading(true);
      await api.lessons.bulkUpdate({ lesson_ids: selectedIds, changes: payload });
      onSuccess();
    } catch (err: any) {
      setError(err?.message || 'Có lỗi xảy ra khi cập nhật.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={loading ? () => {} : onClose}
      ariaLabelledBy={titleId}
      zIndexClass="z-50"
      backdropClassName="fixed inset-0 flex items-center justify-center bg-slate-900/55 backdrop-blur-sm p-4"
      panelClassName="bg-white dark:bg-[#151e34] border border-slate-200 dark:border-[#30415f] rounded-2xl shadow-xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]"
    >
      <div className="flex items-center justify-between p-4 border-b border-slate-200 dark:border-[#30415f]">
        <h3 id={titleId} className="text-lg font-bold text-slate-800 dark:text-[#f4f7ff] flex items-center gap-2">
          <Edit2 className="w-5 h-5 text-blue-500" aria-hidden="true" />
          Chỉnh sửa hàng loạt {selectedIds.length} ca học
        </h3>
        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          aria-label="Đóng"
          className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors p-1 rounded-lg cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-5 overflow-y-auto space-y-4 text-sm">
        {error && (
          <div role="alert" className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 rounded-xl flex gap-2 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <p className="text-xs text-slate-600 dark:text-[#9fb0cc]">
          Chọn các trường bạn muốn thay đổi. Các trường không được chọn sẽ giữ nguyên giá trị cũ.
        </p>

        <div className="space-y-4 border border-slate-200 dark:border-[#30415f] p-4 rounded-xl bg-slate-50/40 dark:bg-[#1c2944]/40">
          {/* Mode */}
          <div className="flex items-center gap-3">
            <input
              id={`${idPrefix}-chk-mode`}
              type="checkbox"
              checked={fieldsToUpdate.mode}
              onChange={() => handleCheckboxChange('mode')}
              aria-label="Cập nhật hình thức học"
              className="w-4 h-4 rounded text-blue-600 cursor-pointer accent-blue-600"
            />
            <label htmlFor={`${idPrefix}-mode`} className="font-medium w-24 text-xs text-slate-700 dark:text-[#c1d0e8]">
              Hình thức
            </label>
            <select
              id={`${idPrefix}-mode`}
              disabled={!fieldsToUpdate.mode}
              value={formData.mode}
              onChange={(e) => setFormData((prev) => ({ ...prev, mode: e.target.value }))}
              className="flex-1 p-2 border border-slate-200 dark:border-[#3b4f72] rounded-lg bg-white dark:bg-[#151e34] text-xs text-slate-800 dark:text-[#dbe5f5] disabled:opacity-50"
            >
              <option value="offline">Offline</option>
              <option value="online">Online</option>
            </select>
          </div>

          {/* Location */}
          <div className="flex items-center gap-3">
            <input
              id={`${idPrefix}-chk-location`}
              type="checkbox"
              checked={fieldsToUpdate.location}
              onChange={() => handleCheckboxChange('location')}
              aria-label="Cập nhật phòng học"
              className="w-4 h-4 rounded text-blue-600 cursor-pointer accent-blue-600"
            />
            <label htmlFor={`${idPrefix}-location`} className="font-medium w-24 text-xs text-slate-700 dark:text-[#c1d0e8]">
              Phòng học
            </label>
            <input
              id={`${idPrefix}-location`}
              type="text"
              disabled={!fieldsToUpdate.location}
              value={formData.location}
              onChange={(e) => setFormData((prev) => ({ ...prev, location: e.target.value }))}
              placeholder="Vd: Phòng 101"
              className="flex-1 p-2 border border-slate-200 dark:border-[#3b4f72] rounded-lg bg-white dark:bg-[#151e34] text-xs text-slate-800 dark:text-[#dbe5f5] disabled:opacity-50"
            />
          </div>

          {/* Status */}
          <div className="flex items-center gap-3">
            <input
              id={`${idPrefix}-chk-status`}
              type="checkbox"
              checked={fieldsToUpdate.status}
              onChange={() => handleCheckboxChange('status')}
              aria-label="Cập nhật trạng thái"
              className="w-4 h-4 rounded text-blue-600 cursor-pointer accent-blue-600"
            />
            <label htmlFor={`${idPrefix}-status`} className="font-medium w-24 text-xs text-slate-700 dark:text-[#c1d0e8]">
              Trạng thái
            </label>
            <select
              id={`${idPrefix}-status`}
              disabled={!fieldsToUpdate.status}
              value={formData.status}
              onChange={(e) => setFormData((prev) => ({ ...prev, status: e.target.value }))}
              className="flex-1 p-2 border border-slate-200 dark:border-[#3b4f72] rounded-lg bg-white dark:bg-[#151e34] text-xs text-slate-800 dark:text-[#dbe5f5] disabled:opacity-50"
            >
              <option value="scheduled">Đã xếp lịch</option>
              <option value="completed">Đã hoàn thành</option>
              <option value="cancelled">Đã hủy</option>
              <option value="rescheduled">Đã dời lịch</option>
            </select>
          </div>

          {/* Start Time */}
          <div className="flex items-center gap-3">
            <input
              id={`${idPrefix}-chk-start`}
              type="checkbox"
              checked={fieldsToUpdate.start_time}
              onChange={() => handleCheckboxChange('start_time')}
              aria-label="Cập nhật giờ bắt đầu"
              className="w-4 h-4 rounded text-blue-600 cursor-pointer accent-blue-600"
            />
            <label htmlFor={`${idPrefix}-start`} className="font-medium w-24 text-xs text-slate-700 dark:text-[#c1d0e8]">
              Bắt đầu
            </label>
            <input
              id={`${idPrefix}-start`}
              type="time"
              disabled={!fieldsToUpdate.start_time}
              value={formData.start_time}
              onChange={(e) => setFormData((prev) => ({ ...prev, start_time: e.target.value }))}
              className="flex-1 p-2 border border-slate-200 dark:border-[#3b4f72] rounded-lg bg-white dark:bg-[#151e34] text-xs text-slate-800 dark:text-[#dbe5f5] disabled:opacity-50"
            />
          </div>

          {/* End Time */}
          <div className="flex items-center gap-3">
            <input
              id={`${idPrefix}-chk-end`}
              type="checkbox"
              checked={fieldsToUpdate.end_time}
              onChange={() => handleCheckboxChange('end_time')}
              aria-label="Cập nhật giờ kết thúc"
              className="w-4 h-4 rounded text-blue-600 cursor-pointer accent-blue-600"
            />
            <label htmlFor={`${idPrefix}-end`} className="font-medium w-24 text-xs text-slate-700 dark:text-[#c1d0e8]">
              Kết thúc
            </label>
            <input
              id={`${idPrefix}-end`}
              type="time"
              disabled={!fieldsToUpdate.end_time}
              value={formData.end_time}
              onChange={(e) => setFormData((prev) => ({ ...prev, end_time: e.target.value }))}
              className="flex-1 p-2 border border-slate-200 dark:border-[#3b4f72] rounded-lg bg-white dark:bg-[#151e34] text-xs text-slate-800 dark:text-[#dbe5f5] disabled:opacity-50"
            />
          </div>
        </div>
      </div>

      <div className="p-4 border-t border-slate-200 dark:border-[#30415f] flex justify-end gap-3 bg-slate-50 dark:bg-[#1c2944]/50 mt-auto">
        <button
          type="button"
          disabled={loading}
          onClick={onClose}
          className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#26395d] rounded-xl transition cursor-pointer disabled:opacity-50"
        >
          Hủy
        </button>
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={loading}
          className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 rounded-xl transition disabled:opacity-50 cursor-pointer"
        >
          {loading ? 'Đang lưu...' : 'Lưu thay đổi'}
        </button>
      </div>
    </Modal>
  );
};
