import React from 'react';

interface ResizableTableHeaderProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  width: number;
  onResizeStart: (event: React.PointerEvent<HTMLElement>) => void;
}

export const ResizableTableHeader: React.FC<ResizableTableHeaderProps> = ({
  width,
  onResizeStart,
  className = '',
  children,
  style,
  ...props
}) => (
  <th
    {...props}
    style={{ ...style, width, minWidth: width }}
    className={`relative ${className}`}
  >
    {children}
    <span
      role="separator"
      aria-orientation="vertical"
      draggable={false}
      aria-label="Điều chỉnh độ rộng cột"
      title="Kéo để điều chỉnh độ rộng cột"
      onPointerDown={onResizeStart}
      onClick={(event) => event.stopPropagation()}
      className="absolute right-0 top-0 z-10 h-full w-1 cursor-col-resize bg-transparent transition-colors hover:bg-blue-400/70"
    />
  </th>
);
