import React, { useId } from 'react';
import { X } from 'lucide-react';
import { Modal } from './Modal';

export interface DrawerTab {
  id: string;
  label: string;
  badge?: string | number;
}

interface DrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  headerLeading?: React.ReactNode;
  headerActions?: React.ReactNode;
  tabs?: DrawerTab[];
  activeTab?: string;
  onTabChange?: (tabId: string) => void;
  footer?: React.ReactNode;
  widthClass?: string;
  children: React.ReactNode;
}

export const Drawer: React.FC<DrawerProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  headerLeading,
  headerActions,
  tabs,
  activeTab,
  onTabChange,
  footer,
  widthClass = 'max-w-2xl',
  children,
}) => {
  const titleId = useId();
  const tabBaseId = useId();

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy={titleId}
      backdropClassName="fixed inset-0 flex justify-end p-0 bg-slate-950/55 backdrop-blur-xs animate-in fade-in duration-150"
      panelClassName={`bg-white dark:bg-[#151e34] border-l border-slate-200 dark:border-[#30415f] shadow-2xl w-full ${widthClass} h-full flex flex-col overflow-hidden animate-in slide-in-from-right duration-200`}
    >
      {/* Header */}
      <div className="shrink-0 border-b border-slate-100 dark:border-[#30415f] px-5 py-4 bg-white dark:bg-[#151e34]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {headerLeading}
            <div className="min-w-0">
              <h3 id={titleId} className="text-base font-bold text-slate-900 dark:text-[#f4f7ff] truncate">
                {title}
              </h3>
              {subtitle && (
                <div className="text-xs text-slate-500 dark:text-[#9fb0cc] mt-0.5 flex flex-wrap items-center gap-2">
                  {subtitle}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {headerActions}
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng bảng chi tiết"
              className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-[#eef4ff] rounded-xl hover:bg-slate-100 dark:hover:bg-[#1c2944] transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Optional WAI-ARIA Tabs */}
        {tabs && tabs.length > 0 && activeTab && onTabChange && (
          <div
            role="tablist"
            aria-label="Các mục chi tiết"
            className="flex items-center gap-1 mt-4 -mb-4 overflow-x-auto pb-0"
          >
            {tabs.map((tab) => {
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`${tabBaseId}-tab-${tab.id}`}
                  role="tab"
                  type="button"
                  aria-selected={isSelected}
                  aria-controls={`${tabBaseId}-panel-${tab.id}`}
                  onClick={() => onTabChange(tab.id)}
                  className={`px-3.5 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer ${
                    isSelected
                      ? 'border-blue-600 text-blue-600 dark:text-[#8fa9ff] dark:border-[#8fa9ff]'
                      : 'border-transparent text-slate-500 dark:text-[#9fb0cc] hover:text-slate-800 dark:hover:text-[#eef4ff]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.badge !== undefined && tab.badge !== null && tab.badge !== '' && (
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                        isSelected
                          ? 'bg-blue-100 text-blue-700 dark:bg-[#1d3263] dark:text-[#b0c1ff]'
                          : 'bg-slate-100 text-slate-500 dark:bg-[#1c2944] dark:text-[#9fb0cc]'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Scrollable Body */}
      <div
        role={tabs && activeTab ? 'tabpanel' : undefined}
        id={tabs && activeTab ? `${tabBaseId}-panel-${activeTab}` : undefined}
        aria-labelledby={tabs && activeTab ? `${tabBaseId}-tab-${activeTab}` : undefined}
        className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-xs text-slate-700 dark:text-[#dbe5f5]"
      >
        {children}
      </div>

      {/* Optional Footer */}
      {footer && (
        <div className="shrink-0 border-t border-slate-100 dark:border-[#30415f] px-5 py-3.5 bg-slate-50/70 dark:bg-[#151e34] flex items-center justify-end gap-2">
          {footer}
        </div>
      )}
    </Modal>
  );
};
