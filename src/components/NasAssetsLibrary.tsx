import React, { useEffect, useRef, useState } from 'react';
import {
  Search,
  RefreshCw,
  Play,
  Square,
  Plus,
  Music,
  Film,
  Image as ImageIcon,
  HardDrive,
  Clapperboard,
} from 'lucide-react';
import { formatFileSize } from '../utils/timecode';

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

export const NasAssetsLibrary: React.FC<NasAssetsLibraryProps> = ({ onImportNasAsset }) => {
  const [available, setAvailable] = useState(true);
  const [categories, setCategories] = useState<string[]>([]);
  const [items, setItems] = useState<NasAssetItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeCat, setActiveCat] = useState<string>('ALL');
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
      setCategories(data.categories || []);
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

  const filtered = items.filter((it) => {
    if (activeCat !== 'ALL' && it.category !== activeCat) return false;
    if (query.trim() && !it.name.toLowerCase().includes(query.trim().toLowerCase()) && !it.subCategory.toLowerCase().includes(query.trim().toLowerCase())) {
      return false;
    }
    return true;
  });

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
            placeholder="ค้นหา SFX, เพลง, กราฟิก, insert บน NAS..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button className="btn-icon" onClick={loadAssets} disabled={loading} title="รีเฟรชรายการ NAS Assets">
          <RefreshCw size={13} />
        </button>
      </div>

      {/* Category Filter Pills */}
      <div
        style={{
          display: 'flex',
          gap: 4,
          padding: '6px 8px',
          borderBottom: '1px solid var(--border-subtle)',
          overflowX: 'auto',
          flexShrink: 0,
        }}
      >
        {['ALL', ...categories].map((cat) => (
          <button
            key={cat}
            onClick={() => setActiveCat(cat)}
            style={{
              padding: '3px 8px',
              borderRadius: 12,
              fontSize: 10.5,
              whiteSpace: 'nowrap',
              background: activeCat === cat ? 'var(--accent)' : '#282828',
              color: activeCat === cat ? '#fff' : '#bbb',
            }}
          >
            {cat === 'ALL' ? `ทั้งหมด (${items.length})` : cat}
          </button>
        ))}
      </div>

      {/* Asset List */}
      <div className="panel-body" style={{ padding: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
        {loading && items.length === 0 ? (
          <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)' }}>
            กำลังโหลดรายการจาก NAS...
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)' }}>
            ไม่พบไฟล์ที่ค้นหา
          </div>
        ) : (
          filtered.map((item) => (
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
                  {item.subCategory} ·{' '}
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
          ))
        )}
      </div>
    </div>
  );
};
