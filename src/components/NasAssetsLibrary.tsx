import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  RefreshCw,
  Play,
  Square,
  Plus,
  Film,
  Image as ImageIcon,
  HardDrive,
  Clapperboard,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
} from 'lucide-react';
import { formatFileSize } from '../utils/timecode';
import { arrangeAssets, AssetGroup, AssetKind } from '../utils/assetGroups';

export interface NasAssetItem {
  id: string;
  name: string;
  path: string;
  category: string;
  subCategory: string;
  mediaType: 'audio' | 'video' | 'image' | 'project';
  size: number;
  streamUrl: string;
  // เฉพาะ mediaType 'project'
  duration?: number;
  clipCount?: number;
}

interface NasAssetsLibraryProps {
  onImportNasAsset: (item: NasAssetItem, addToTimeline: boolean) => Promise<void>;
}

/** หมวดที่เลือกและหัวข้อที่กางหรือพับไว้ จำไว้ให้ตอนกลับมาที่แท็บนี้ */
interface View {
  kind: string;
  open: Record<string, boolean>;
}
const VIEW_KEY = 'cutpro_nas_assets_view_v1';
const ALL = 'ALL';
const SHORT_LIST = 12; // หมวดที่มีไฟล์ไม่เกินนี้กางไว้ให้เลย

function loadView(): View {
  try {
    return { kind: ALL, open: {}, ...JSON.parse(localStorage.getItem(VIEW_KEY) || '{}') };
  } catch {
    return { kind: ALL, open: {} };
  }
}

export const NasAssetsLibrary: React.FC<NasAssetsLibraryProps> = ({ onImportNasAsset }) => {
  const [available, setAvailable] = useState(true);
  const [items, setItems] = useState<NasAssetItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<View>(loadView);
  const [query, setQuery] = useState('');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const loadAssets = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/nas-assets');
      const data = await res.json();
      setAvailable(Boolean(data.available));
      setItems(data.items || []);
    } catch {
      setAvailable(false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAssets();
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const togglePreview = (item: NasAssetItem) => {
    if (playingId === item.id) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audio = new Audio(item.streamUrl);
    audio.onended = () => setPlayingId(null);
    audio.play().catch(() => {});
    audioRef.current = audio;
    setPlayingId(item.id);
  };

  const handleUse = async (item: NasAssetItem, addToTimeline: boolean) => {
    setBusyId(item.id);
    try {
      await onImportNasAsset(item, addToTimeline);
    } finally {
      setBusyId(null);
    }
  };

  const changeView = (patch: Partial<View>) => {
    const next = { ...view, ...patch };
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify(next));
    } catch {
      /* จำไม่ได้ก็ยังใช้งานได้ */
    }
  };

  const searching = query.trim() !== '';
  const kinds = useMemo(() => arrangeAssets(items), [items]);
  const found = useMemo(() => (searching ? arrangeAssets(items, query) : kinds), [searching, items, query, kinds]);
  const foundCount = found.reduce((n, k) => n + k.count, 0);
  const active = kinds.find((k) => k.id === view.kind); // ไม่มี = ทั้งหมด
  const shown = active ? found.filter((k) => k.id === active.id) : found;

  /** หมวดที่ไม่มีหัวข้อย่อย */
  const isPlain = (kind: AssetKind<NasAssetItem>) => kind.groups.length === 1 && kind.groups[0].label === kind.label;
  const isOpen = (kind: AssetKind<NasAssetItem>, group: AssetGroup<NasAssetItem>) =>
    searching || (active ? isPlain(kind) || (view.open[group.id] ?? kind.count <= SHORT_LIST) : view.open[group.id] ?? false);
  const openItems = shown.flatMap((k) => k.groups.filter((g) => isOpen(k, g)).flatMap((g) => g.topics.flatMap((t) => t.items)));
  const allOpen = shown.every((k) => k.groups.every((g) => isOpen(k, g)));

  // พับหัวข้อหรือเปลี่ยนหมวดแล้วปุ่มหยุดหายไปด้วย จึงหยุดเสียงตัวอย่างให้
  const lostPreview = playingId !== null && !openItems.some((it) => it.id === playingId);
  useEffect(() => {
    if (!lostPreview) return;
    audioRef.current?.pause();
    setPlayingId(null);
  }, [lostPreview]);

  const renderItem = (item: NasAssetItem) => (
    <div
      key={item.id}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        flexShrink: 0,
        padding: '6px 8px',
        background: '#181818',
        border: '1px solid var(--border-subtle)',
        borderRadius: 4,
      }}
    >
      {item.mediaType === 'audio' ? (
        <button
          className={`btn-icon ${playingId === item.id ? 'active' : ''}`}
          style={{ width: 24, height: 24, flexShrink: 0 }}
          onClick={() => togglePreview(item)}
          title="กดฟังเสียงตัวอย่าง"
        >
          {playingId === item.id ? <Square size={11} /> : <Play size={11} />}
        </button>
      ) : item.mediaType === 'project' ? (
        <Clapperboard size={15} color="#8fd18a" style={{ flexShrink: 0 }} />
      ) : item.mediaType === 'video' ? (
        <Film size={15} color="#5aa3e6" style={{ flexShrink: 0 }} />
      ) : (
        <ImageIcon size={15} color="#e6a85a" style={{ flexShrink: 0 }} />
      )}

      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontSize: 11.5,
            fontWeight: 500,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
          title={item.path}
        >
          {item.name}
        </div>
        <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
          {item.mediaType === 'project'
            ? `โปรเจกต์ ${item.clipCount} ชิ้น · ${(item.duration ?? 0).toFixed(1)} วิ`
            : formatFileSize(item.size)}
        </div>
      </div>

      <button
        className="btn"
        style={{ padding: '3px 7px', fontSize: 10.5, flexShrink: 0 }}
        disabled={busyId === item.id}
        onClick={() => handleUse(item, true)}
        title={
          item.mediaType === 'project'
            ? 'แทรกทุกชิ้นของโปรเจกต์นี้ที่หัวอ่าน บนแทร็กที่ว่าง'
            : 'นำเข้าจาก NAS และวางลง Timeline ทันที'
        }
      >
        <Plus size={12} />
        {busyId === item.id ? '...' : item.mediaType === 'project' ? 'แทรก' : 'ใช้เลย'}
      </button>
    </div>
  );

  if (!available) {
    return (
      <div
        style={{
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          color: 'var(--text-muted)',
          padding: 20,
          textAlign: 'center',
        }}
      >
        <HardDrive size={28} color="#555" />
        <div>ไม่พบโฟลเดอร์ NAS (`/Volumes/Media_Library/03_Assets`)</div>
        <button className="btn" onClick={loadAssets}>
          <RefreshCw size={13} />
          ลองเชื่อมต่อใหม่
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <div className="bin-toolbar">
        <div style={{ position: 'relative', flex: 1, display: 'flex', alignItems: 'center' }}>
          <Search size={12} color="#777" style={{ position: 'absolute', left: 8 }} />
          <input
            className="bin-search"
            style={{ paddingLeft: 24 }}
            placeholder="ค้นหาชื่อไฟล์หรือหมวด เช่น ฝน แจ๊ส whoosh"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button
          className="btn-icon"
          disabled={searching || shown.length === 0}
          onClick={() =>
            changeView({
              open: { ...view.open, ...Object.fromEntries(shown.flatMap((k) => k.groups.map((g) => [g.id, !allOpen]))) },
            })
          }
          title={allOpen ? 'พับทุกหัวข้อ' : 'กางทุกหัวข้อ'}
        >
          {allOpen ? <ChevronsDownUp size={13} /> : <ChevronsUpDown size={13} />}
        </button>
        <button className="btn-icon" onClick={loadAssets} disabled={loading} title="รีเฟรชรายการ NAS Assets">
          <RefreshCw size={13} />
        </button>
      </div>

      {/* หมวดใหญ่ ตัวเลข = จำนวนไฟล์ (ตอนค้นหา = จำนวนที่พบ) */}
      <div className="nas-kinds">
        {[{ id: ALL, label: 'ทั้งหมด' }, ...kinds].map(({ id, label }) => {
          const count = id === ALL ? foundCount : found.find((k) => k.id === id)?.count ?? 0;
          return (
            <button
              key={id}
              className={`nas-chip ${id === (active?.id ?? ALL) ? 'active' : ''} ${count ? '' : 'none'}`}
              aria-pressed={id === (active?.id ?? ALL)}
              onClick={() => changeView({ kind: id })}
              title={id === ALL ? undefined : `03_Assets/${id}`}
            >
              {label} <small>{count}</small>
            </button>
          );
        })}
      </div>

      {/* Asset List */}
      <div className="panel-body nas-list">
        {loading && items.length === 0 ? (
          <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)' }}>
            กำลังโหลดรายการจาก NAS...
          </div>
        ) : shown.length === 0 ? (
          <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)' }}>
            {active && foundCount > 0 ? (
              <>
                <div style={{ marginBottom: 8 }}>ไม่พบใน {active.label}</div>
                <button className="btn" onClick={() => changeView({ kind: ALL })}>
                  ดูที่พบในหมวดอื่น {foundCount} ไฟล์
                </button>
              </>
            ) : (
              'ไม่พบไฟล์ที่ค้นหา'
            )}
          </div>
        ) : (
          shown.map((kind) => (
            <React.Fragment key={kind.id}>
              {!active && !isPlain(kind) && (
                <h4 className="nas-kind">
                  {kind.label} <small>{kind.count}</small>
                </h4>
              )}
              {kind.groups.map((group) => {
                const open = isOpen(kind, group);
                return (
                  <section key={group.id} className="nas-group">
                    {!(active && isPlain(kind)) && (
                      <button
                        className="nas-head"
                        aria-expanded={open}
                        disabled={searching}
                        onClick={() => changeView({ open: { ...view.open, [group.id]: !open } })}
                      >
                        {searching ? null : open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        {group.label}
                        <small>{group.count}</small>
                      </button>
                    )}
                    {open &&
                      group.topics.map((topic) => (
                        <React.Fragment key={topic.id}>
                          {topic.label && <div className="nas-topic">{topic.label}</div>}
                          {topic.items.map(renderItem)}
                        </React.Fragment>
                      ))}
                  </section>
                );
              })}
            </React.Fragment>
          ))
        )}
      </div>
    </div>
  );
};
