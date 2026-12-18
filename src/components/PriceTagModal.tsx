import React, { useMemo, useState } from 'react';
import { Tag, X } from 'lucide-react';
import { SequenceSettings } from '../types/editor';
import { StyledText, resolveTextStyle, textBoxCss } from '../utils/textStyle';
import { getSafeZonePreset, safeZoneFractions } from '../utils/safeZone';
import {
  OverlayItem,
  PRICE_TAG_THEMES,
  PriceTagAnchor,
  PriceTagOptions,
  buildPriceTagItems,
  discountPercent,
  loadPriceTagOptions,
  savePriceTagOptions,
} from '../utils/priceTag';

interface PriceTagModalProps {
  sequence: SequenceSettings;
  playhead: number;
  onInsert: (items: OverlayItem[], atTime: number, duration: number) => void;
  onClose: () => void;
}

const readSafePreset = () => {
  try {
    return JSON.parse(localStorage.getItem('cutpro.safeZone.v1') || '{}').preset as string | undefined;
  } catch {
    return undefined;
  }
};

const fieldLabel: React.CSSProperties = { fontSize: 11.5, color: '#aaa', marginBottom: 4 };
const inputStyle: React.CSSProperties = { height: 28, padding: '0 8px', width: '100%' };

export const PriceTagModal: React.FC<PriceTagModalProps> = ({ sequence, playhead, onInsert, onClose }) => {
  const [o, setO] = useState<PriceTagOptions>(loadPriceTagOptions);
  const set = (p: Partial<PriceTagOptions>) => setO((prev) => ({ ...prev, ...p }));
  const safePresetId = useMemo(readSafePreset, []);
  const vertical = sequence.height > sequence.width;
  const items = useMemo(() => buildPriceTagItems(o, sequence, safePresetId), [o, sequence, safePresetId]);
  const pct = discountPercent(o.oldPrice, o.newPrice);

  // พรีวิวย่อส่วน
  const s = Math.min(360 / sequence.height, 300 / sequence.width);
  const previewH = sequence.height * s;
  const previewW = sequence.width * s;
  const f = vertical ? safeZoneFractions(getSafeZonePreset(safePresetId)) : null;

  const insert = () => {
    savePriceTagOptions(o);
    onInsert(items, playhead, o.duration);
    onClose();
  };

  const seg = (active: boolean): React.CSSProperties => ({
    flex: 1,
    fontSize: 11.5,
    padding: '5px 6px',
    borderColor: active ? 'var(--accent)' : undefined,
    color: active ? '#fff' : undefined,
    background: active ? 'rgba(79, 140, 255, 0.18)' : undefined,
  });

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: Math.round(previewW + 420), maxWidth: '96vw' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Tag size={15} />
            ป้ายราคา & ปุ่มชวนกด
          </span>
          <button className="btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'row', alignItems: 'flex-start', gap: 16 }}>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <div style={{ flex: 1 }}>
                <div style={fieldLabel}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <input type="checkbox" checked={o.showOld} onChange={(e) => set({ showOld: e.target.checked })} />
                    ราคาเดิม (ขีดฆ่า)
                  </label>
                </div>
                <input style={inputStyle} value={o.oldPrice} inputMode="decimal" disabled={!o.showOld} onChange={(e) => set({ oldPrice: e.target.value })} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={fieldLabel}>ราคาใหม่</div>
                <input style={inputStyle} value={o.newPrice} inputMode="decimal" autoFocus onChange={(e) => set({ newPrice: e.target.value })} />
              </div>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#ddd' }}>
              <input type="checkbox" checked={o.showBadge} onChange={(e) => set({ showBadge: e.target.checked })} />
              ป้ายส่วนลด {pct !== null ? <b style={{ color: '#ff8a65' }}>-{pct}%</b> : <span style={{ color: '#777' }}>(ใส่ราคาเดิมที่แพงกว่า)</span>}
            </label>

            <div>
              <div style={fieldLabel}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <input type="checkbox" checked={o.showCta} onChange={(e) => set({ showCta: e.target.checked })} />
                  ปุ่มชวนกด
                </label>
              </div>
              <input style={inputStyle} value={o.ctaText} disabled={!o.showCta} onChange={(e) => set({ ctaText: e.target.value })} />
              <div style={{ display: 'flex', gap: 4, marginTop: 5, flexWrap: 'wrap' }}>
                {['กดตะกร้าเลย 👇', 'กดตะกร้าสีส้มได้เลย!', 'ของมีจำนวนจำกัด!', 'ลิงก์อยู่ในตะกร้า 🛒'].map((t) => (
                  <button key={t} className="btn" style={{ fontSize: 10.5, padding: '2px 6px' }} disabled={!o.showCta} onClick={() => set({ ctaText: t })}>
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div style={fieldLabel}>สไตล์</div>
              <div style={{ display: 'flex', gap: 5 }}>
                {PRICE_TAG_THEMES.map((t) => (
                  <button key={t.id} className="btn" style={seg(o.theme === t.id)} onClick={() => set({ theme: t.id })}>
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div style={fieldLabel}>ตำแหน่ง {vertical ? `(เว้นพื้นที่ปุ่มของ ${getSafeZonePreset(safePresetId).label})` : ''}</div>
              <div style={{ display: 'flex', gap: 5 }}>
                {([
                  ['top', 'บน'],
                  ['center', 'กลาง'],
                  ['bottom', 'ล่าง'],
                ] as [PriceTagAnchor, string][]).map(([v, l]) => (
                  <button key={v} className="btn" style={seg(o.anchor === v)} onClick={() => set({ anchor: v })}>
                    {l}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div style={fieldLabel}>แสดงนาน</div>
              <div style={{ display: 'flex', gap: 5 }}>
                {[3, 4, 5, 8].map((v) => (
                  <button key={v} className="btn" style={seg(o.duration === v)} onClick={() => set({ duration: v })}>
                    {v} วิ
                  </button>
                ))}
              </div>
            </div>

            <div style={{ fontSize: 10.5, color: '#777', lineHeight: 1.5 }}>
              ใส่ที่หัวอ่าน แต่ละชิ้นเป็นข้อความแยก แก้คำ สี หรือตำแหน่งต่อได้ใน Effect Controls และลิงก์กันไว้ ลากบนไทม์ไลน์จะย้ายไปทั้งชุด
            </div>
          </div>

          <div style={{ flexShrink: 0 }}>
            <div
              style={{
                position: 'relative',
                width: previewW,
                height: previewH,
                background: 'linear-gradient(160deg, #3a4a5c, #1c232c)',
                borderRadius: 4,
                overflow: 'hidden',
              }}
            >
              {f && (
                <>
                  <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: `${f.top * 100}%`, background: 'rgba(239,68,68,0.14)' }} />
                  <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: `${f.bottom * 100}%`, background: 'rgba(239,68,68,0.18)' }} />
                  <div style={{ position: 'absolute', right: 0, top: `${f.top * 100}%`, bottom: `${f.bottom * 100}%`, width: `${f.right * 100}%`, background: 'rgba(239,68,68,0.1)' }} />
                </>
              )}
              {items.map((it) => {
                const rts = resolveTextStyle(it.textStyle);
                return (
                  <div
                    key={it.key}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transform: `translate(${it.posX * s}px, ${it.posY * s}px)`,
                      pointerEvents: 'none',
                    }}
                  >
                    <div style={{ ...textBoxCss(rts, s), maxWidth: '88%' }}>
                      <StyledText style={rts} scale={s} text={it.textStyle.content} />
                    </div>
                  </div>
                );
              })}
            </div>
            <div style={{ fontSize: 10, color: '#777', marginTop: 4, textAlign: 'center' }}>
              พรีวิว {sequence.width}×{sequence.height}
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>
            ยกเลิก
          </button>
          <button className="btn btn-primary" onClick={insert} disabled={items.length === 0}>
            <Tag size={13} />
            ใส่ที่หัวอ่าน
          </button>
        </div>
      </div>
    </div>
  );
};
