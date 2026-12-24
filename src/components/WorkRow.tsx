import React from 'react';

/** งานหนึ่งรายการ พร้อมปุ่มทางขวา */
export const WorkRow: React.FC<{
  name: string;
  title?: string;
  note?: string;
  detail: string;
  work: { vertical: boolean; clipCount: number; duration: number };
  children: React.ReactNode;
}> = ({ name, title = name, note, detail, work, children }) => (
  <div className="recover-row">
    <div style={{ flex: 1, minWidth: 0 }}>
      <div title={title} className="recover-name">
        <span>{name}</span>
        {note && <em>{note}</em>}
      </div>
      <div style={{ fontSize: 11, color: '#999', marginTop: 2 }}>
        {`${detail} · ${work.vertical ? '9:16' : '16:9'} · ${work.clipCount} คลิป · ${Math.round(work.duration)} วินาที`}
      </div>
    </div>
    {children}
  </div>
);
