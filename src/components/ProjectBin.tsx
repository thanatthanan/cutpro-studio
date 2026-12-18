import React, { useMemo, useState, useEffect } from 'react';
import {
  Folder,
  FolderPlus,
  Image as ImageIcon,
  Music,
  Pencil,
  Trash2,
  X,
  Film,
  Plus,
  Search,
  UploadCloud,
  BookmarkPlus,
  RefreshCw,
  LayoutGrid,
  Grid3x3,
  List,
  CheckSquare,
  Square,
  ListPlus,
  ArrowUpDown,
} from 'lucide-react';
import { MediaAsset } from '../types/editor';
import { formatFileSize, formatShortTime } from '../utils/timecode';

export type BinViewMode = 'grid' | 'compact' | 'list';
export type BinSortMode = 'name-asc' | 'name-desc' | 'duration-asc' | 'duration-desc' | 'type' | 'import';
export type BinCategoryFilter = string;

export interface CustomBinFolder {
  id: string;
  name: string;
  parentId?: string | null;
}

const VIEW_MODE_STORAGE_KEY = 'cutpro_bin_view_mode';
const SORT_MODE_STORAGE_KEY = 'cutpro_bin_sort_mode';
const CATEGORY_FILTER_STORAGE_KEY = 'cutpro_bin_category_filter';
const CUSTOM_FOLDERS_STORAGE_KEY = 'cutpro_bin_custom_folders_v1';
const FOLDER_MAP_STORAGE_KEY = 'cutpro_bin_folder_map_v1';

interface ProjectBinProps {
  assets: MediaAsset[];
  usedCounts?: Record<string, number>; // assetId → จำนวนคลิปบนไทม์ไลน์
  timelineSelectedAssetIds?: string[]; // ไฟล์ของคลิปที่เลือกบนไทม์ไลน์ (ไฮไลต์ + เลื่อนให้เห็น)
  onImportLocal: () => void;
  onUploadFiles: (files: FileList, folderNames?: string[]) => Promise<MediaAsset[] | void> | void;
  onAddToTimeline: (asset: MediaAsset) => void;
  onOpenInSource?: (asset: MediaAsset) => void;
  onAddMultipleToTimeline: (assets: MediaAsset[]) => void;
  onSaveToNasLibrary: (asset: MediaAsset) => void;
  onDeleteAssets: (assetIds: string[]) => void;
  onReloadFootage: () => void;
  reloadingFootage: boolean;
  mediaReloadKey: number;
  importing: boolean;
  importProgress: { percent: number; label: string } | null;
}

// ไฟล์ที่ Upload เข้ามาจะถูกเติมเลขเวลา (เช่น 1797413159723_) ไว้หน้าชื่อ — ตัดออกก่อนเรียง
// เพื่อให้ "เรียงตามชื่อ" ใช้ชื่อไฟล์จริงจากกล้อง ไม่ใช่ลำดับที่ Upload
const sortName = (name: string) => name.replace(/^\d{12,14}_/, '');
const naturalCompare = (a: string, b: string) =>
  sortName(a).localeCompare(sortName(b), undefined, { numeric: true, sensitivity: 'base' });

export const ProjectBin: React.FC<ProjectBinProps> = ({
  assets,
  usedCounts = {},
  timelineSelectedAssetIds = [],
  onImportLocal,
  onUploadFiles,
  onAddToTimeline,
  onOpenInSource,
  onAddMultipleToTimeline,
  onSaveToNasLibrary,
  onDeleteAssets,
  onReloadFootage,
  reloadingFootage,
  mediaReloadKey,
  importing,
  importProgress,
}) => {
  const [query, setQuery] = useState('');
  const [dragOver, setDragOver] = useState(false);

  const [viewMode, setViewMode] = useState<BinViewMode>(() => {
    try {
      const saved = localStorage.getItem(VIEW_MODE_STORAGE_KEY);
      if (saved === 'grid' || saved === 'compact' || saved === 'list') return saved;
    } catch {
      // ignore
    }
    return 'grid';
  });

  const [hideUsed, setHideUsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('cutpro_bin_hide_used_v1') === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('cutpro_bin_hide_used_v1', hideUsed ? '1' : '0');
    } catch {}
  }, [hideUsed]);

  const firstSelectedAsset = timelineSelectedAssetIds[0];
  useEffect(() => {
    if (!firstSelectedAsset) return;
    const el = document.querySelector(`[data-asset-id="${firstSelectedAsset}"]`);
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [firstSelectedAsset]);

  const [sortMode, setSortMode] = useState<BinSortMode>(() => {
    try {
      const saved = localStorage.getItem(SORT_MODE_STORAGE_KEY);
      if (
        saved === 'name-asc' ||
        saved === 'name-desc' ||
        saved === 'duration-asc' ||
        saved === 'duration-desc' ||
        saved === 'type' ||
        saved === 'import'
      ) {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'name-asc';
  });

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<BinCategoryFilter>(() => {
    try {
      return localStorage.getItem(CATEGORY_FILTER_STORAGE_KEY) || 'all';
    } catch {
      // ignore
    }
    return 'all';
  });

  const [customFolders, setCustomFolders] = useState<CustomBinFolder[]>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_FOLDERS_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [folderMap, setFolderMap] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(FOLDER_MAP_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });

  const [creatingFolder, setCreatingFolder] = useState(false);
  const [creatingParentId, setCreatingParentId] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);
  const [binMenu, setBinMenu] = useState<
    | { kind: 'area'; x: number; y: number }
    | { kind: 'folder'; x: number; y: number; folder: CustomBinFolder }
    | { kind: 'asset'; x: number; y: number; assetIds: string[] }
    | null
  >(null);

  useEffect(() => {
    try {
      localStorage.setItem(CATEGORY_FILTER_STORAGE_KEY, categoryFilter);
    } catch {
      // ignore
    }
  }, [categoryFilter]);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_FOLDERS_STORAGE_KEY, JSON.stringify(customFolders));
    } catch {
      // ignore
    }
  }, [customFolders]);

  useEffect(() => {
    try {
      localStorage.setItem(FOLDER_MAP_STORAGE_KEY, JSON.stringify(folderMap));
    } catch {
      // ignore
    }
  }, [folderMap]);

  // Sync assets that declare a binFolder (e.g. "insert") into the Project Bin folder tree
  useEffect(() => {
    const tagged = assets.filter((a) => a.binFolder);
    if (tagged.length === 0) return;

    let nextFolders = [...customFolders];
    let foldersChanged = false;
    const nextMap = { ...folderMap };
    let mapChanged = false;

    for (const a of tagged) {
      const targetName = (a.binFolder || '').trim();
      if (!targetName) continue;
      let folder = nextFolders.find(
        (f) => f.name.toLowerCase() === targetName.toLowerCase() && (f.parentId || 'video') === 'video'
      );
      if (!folder) {
        folder = { id: `fld_${targetName.toLowerCase().replace(/[^a-z0-9_]/g, '_')}`, name: targetName, parentId: 'video' };
        nextFolders.push(folder);
        foldersChanged = true;
      }
      if (nextMap[a.id] !== folder.id) {
        nextMap[a.id] = folder.id;
        mapChanged = true;
      }
    }

    if (foldersChanged) setCustomFolders(nextFolders);
    if (mapChanged) setFolderMap(nextMap);
  }, [assets]);

  useEffect(() => {
    if (!binMenu) return;
    const close = () => setBinMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('blur', close);
    };
  }, [binMenu]);

  const BUILTIN_PARENTS: Record<string, { id: string; name: string }> = {
    video: { id: 'video', name: 'วิดีโอ' },
    audio: { id: 'audio', name: 'เสียง/เพลง' },
    image: { id: 'image', name: 'รูปภาพ' },
  };

  const getFolderBreadcrumb = (folderId: string): CustomBinFolder[] => {
    const trail: CustomBinFolder[] = [];
    let currId: string | null | undefined = folderId;
    const guard = new Set<string>();
    while (currId && !guard.has(currId)) {
      guard.add(currId);
      const custom = customFolders.find((f) => f.id === currId);
      if (custom) {
        trail.unshift(custom);
        currId = custom.parentId;
      } else if (BUILTIN_PARENTS[currId]) {
        trail.unshift({ id: currId, name: BUILTIN_PARENTS[currId].name, parentId: null });
        currId = null;
      } else {
        currId = null;
      }
    }
    return trail;
  };

  const getDescendantFolderIds = (folderId: string): Set<string> => {
    const ids = new Set<string>([folderId]);
    let added = true;
    while (added) {
      added = false;
      for (const f of customFolders) {
        if (f.parentId && ids.has(f.parentId) && !ids.has(f.id)) {
          ids.add(f.id);
          added = true;
        }
      }
    }
    return ids;
  };

  const handleCreateFolder = (nameInput: string, parentId: string | null = null, moveAssetIds?: string[]) => {
    const trimmed = nameInput.trim();
    if (!trimmed) return;
    const id = `fld_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const parentNames = parentId ? getFolderBreadcrumb(parentId).map((f) => f.name) : [];
    setCustomFolders((prev) => [...prev, { id, name: trimmed, parentId }]);
    if (moveAssetIds && moveAssetIds.length > 0) {
      setFolderMap((prev) => {
        const next = { ...prev };
        moveAssetIds.forEach((aid) => {
          next[aid] = id;
        });
        return next;
      });
    }
    setCategoryFilter(id);
    setCreatingFolder(false);
    setCreatingParentId(null);
    setNewFolderName('');
    fetch('/api/uploads/mkdir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: trimmed, parentNames }),
    }).catch(() => {});
  };

  const handleRenameFolder = (folderId: string, nextName: string) => {
    const trimmed = nextName.trim();
    if (trimmed) {
      setCustomFolders((prev) =>
        prev.map((f) => (f.id === folderId ? { ...f, name: trimmed } : f))
      );
    }
    setRenamingFolderId(null);
    setRenameValue('');
  };

  const handleDeleteFolder = (folderId: string) => {
    const removeIds = getDescendantFolderIds(folderId);
    setCustomFolders((prev) => prev.filter((f) => !removeIds.has(f.id)));
    setFolderMap((prev) => {
      const next: Record<string, string> = {};
      for (const [aid, fid] of Object.entries(prev)) {
        if (!removeIds.has(fid)) next[aid] = fid;
      }
      return next;
    });
    if (removeIds.has(categoryFilter)) setCategoryFilter('all');
  };

  const assignAssetsToFolder = (assetIds: string[], folderId: string | null) => {
    setFolderMap((prev) => {
      const next = { ...prev };
      for (const aid of assetIds) {
        if (folderId) next[aid] = folderId;
        else delete next[aid];
      }
      return next;
    });
  };

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_MODE_STORAGE_KEY, viewMode);
    } catch {
      // ignore
    }
  }, [viewMode]);

  useEffect(() => {
    try {
      localStorage.setItem(SORT_MODE_STORAGE_KEY, sortMode);
    } catch {
      // ignore
    }
  }, [sortMode]);

  // Prune selection if assets are removed
  useEffect(() => {
    const validIds = new Set(assets.map((a) => a.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [assets]);

  const rootCustomFolders = useMemo(
    () => customFolders.filter((f) => !f.parentId),
    [customFolders]
  );

  const activeFolderNode = useMemo(() => {
    if (BUILTIN_PARENTS[categoryFilter]) {
      return { id: categoryFilter, name: BUILTIN_PARENTS[categoryFilter].name, parentId: null };
    }
    return customFolders.find((f) => f.id === categoryFilter) || null;
  }, [customFolders, categoryFilter]);

  const activeCustomFolder = activeFolderNode;

  const activeBreadcrumb = useMemo(
    () => (activeFolderNode ? getFolderBreadcrumb(activeFolderNode.id) : []),
    [activeFolderNode, customFolders]
  );

  const activeSubfolders = useMemo(
    () =>
      activeFolderNode
        ? customFolders.filter((f) => f.parentId === activeFolderNode.id)
        : [],
    [activeFolderNode, customFolders]
  );

  const flattenedCustomFolders = useMemo(() => {
    const result: Array<{ folder: CustomBinFolder; depth: number }> = [];
    const walk = (parentId: string | null, depth: number) => {
      for (const f of customFolders) {
        if ((f.parentId || null) === parentId) {
          result.push({ folder: f, depth });
          walk(f.id, depth + 1);
        }
      }
    };
    walk(null, 0);
    for (const bid of ['video', 'audio', 'image']) {
      walk(bid, 0);
    }
    return result;
  }, [customFolders]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: assets.length, video: 0, audio: 0, image: 0 };
    for (const f of customFolders) counts[f.id] = 0;
    for (const a of assets) {
      if (a.mediaType === 'video') counts.video++;
      else if (a.mediaType === 'audio') counts.audio++;
      else if (a.mediaType === 'image') counts.image++;
      const fid = folderMap[a.id];
      if (fid) {
        let curr = customFolders.find((f) => f.id === fid);
        const guard = new Set<string>();
        while (curr && !guard.has(curr.id)) {
          guard.add(curr.id);
          counts[curr.id] = (counts[curr.id] || 0) + 1;
          curr = curr.parentId ? customFolders.find((f) => f.id === curr!.parentId) : undefined;
        }
      }
    }
    return counts;
  }, [assets, customFolders, folderMap]);

  const sortedFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const activeFolderIds = activeCustomFolder
      ? getDescendantFolderIds(activeCustomFolder.id)
      : null;
    const byCategory =
      categoryFilter === 'all'
        ? assets
        : categoryFilter === 'video' || categoryFilter === 'audio' || categoryFilter === 'image'
          ? assets.filter((a) => a.mediaType === categoryFilter)
          : assets.filter((a) => activeFolderIds?.has(folderMap[a.id]));
    const byUse = hideUsed ? byCategory.filter((a) => !usedCounts[a.id]) : byCategory;
    const list = q
      ? byUse.filter((a) => a.name.toLowerCase().includes(q))
      : [...byUse];

    if (sortMode === 'import') return list;

    return list.sort((a, b) => {
      switch (sortMode) {
        case 'name-asc':
          return naturalCompare(a.name, b.name);
        case 'name-desc':
          return naturalCompare(b.name, a.name);
        case 'duration-asc':
          return (a.duration || 0) - (b.duration || 0) || naturalCompare(a.name, b.name);
        case 'duration-desc':
          return (b.duration || 0) - (a.duration || 0) || naturalCompare(a.name, b.name);
        case 'type':
          return a.mediaType.localeCompare(b.mediaType) || naturalCompare(a.name, b.name);
        default:
          return 0;
      }
    });
  }, [assets, categoryFilter, folderMap, query, sortMode, hideUsed, usedCounts]);

  const selectedInView = useMemo(
    () => sortedFiltered.filter((a) => selectedIds.has(a.id)),
    [sortedFiltered, selectedIds]
  );

  const allSelected =
    sortedFiltered.length > 0 && selectedInView.length === sortedFiltered.length;

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
      setLastSelectedId(null);
    } else {
      setSelectedIds(new Set(sortedFiltered.map((a) => a.id)));
      if (sortedFiltered.length > 0) {
        setLastSelectedId(sortedFiltered[sortedFiltered.length - 1].id);
      }
    }
  };

  const toggleSingleCheckbox = (assetId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(assetId)) next.delete(assetId);
      else next.add(assetId);
      return next;
    });
    setLastSelectedId(assetId);
  };

  const handleItemClick = (assetId: string, e: React.MouseEvent) => {
    if (e.shiftKey && lastSelectedId) {
      const startIdx = sortedFiltered.findIndex((a) => a.id === lastSelectedId);
      const endIdx = sortedFiltered.findIndex((a) => a.id === assetId);
      if (startIdx !== -1 && endIdx !== -1) {
        const [from, to] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
        const rangeIds = sortedFiltered.slice(from, to + 1).map((a) => a.id);
        setSelectedIds((prev) => {
          const next = new Set(e.metaKey || e.ctrlKey ? prev : []);
          rangeIds.forEach((id) => next.add(id));
          return next;
        });
        return;
      }
    }

    if (e.metaKey || e.ctrlKey) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(assetId)) next.delete(assetId);
        else next.add(assetId);
        return next;
      });
      setLastSelectedId(assetId);
      return;
    }

    // Normal click: toggle selection of this item (if it's the only selected item, deselect; otherwise select it)
    setSelectedIds((prev) => {
      if (prev.size === 1 && prev.has(assetId)) {
        return new Set();
      }
      return new Set([assetId]);
    });
    setLastSelectedId(assetId);
  };

  const handleDeleteAssets = (assetIds: string[]) => {
    if (assetIds.length === 0) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      assetIds.forEach((id) => next.delete(id));
      return next;
    });
    setFolderMap((prev) => {
      const next = { ...prev };
      assetIds.forEach((id) => delete next[id]);
      return next;
    });
    onDeleteAssets(assetIds);
  };

  const handleBatchAddToTimeline = () => {
    const targetAssets = selectedInView.length > 0 ? selectedInView : sortedFiltered;
    if (targetAssets.length === 0) return;
    onAddMultipleToTimeline(targetAssets);
  };

  const handleDragStart = (asset: MediaAsset, e: React.DragEvent) => {
    // If dragging an item that's part of a multi-selection, drag all selected items in current sorted order
    if (selectedIds.has(asset.id) && selectedInView.length > 1) {
      e.dataTransfer.setData(
        'application/x-cutpro-assets',
        JSON.stringify(selectedInView.map((a) => a.id))
      );
      e.dataTransfer.setData('application/x-cutpro-asset', asset.id);
    } else {
      e.dataTransfer.setData('application/x-cutpro-asset', asset.id);
    }
    e.dataTransfer.effectAllowed = 'copy';
  };

  const uploadFilesToTargetFolder = async (files: FileList, targetFolderId: string | null) => {
    const isCustomTarget =
      Boolean(targetFolderId) &&
      targetFolderId !== 'all' &&
      !BUILTIN_PARENTS[targetFolderId!];
    const folderNames = isCustomTarget
      ? getFolderBreadcrumb(targetFolderId!).map((b) => b.name)
      : undefined;
    const uploaded = await onUploadFiles(files, folderNames);
    if (isCustomTarget && Array.isArray(uploaded) && uploaded.length > 0) {
      assignAssetsToFolder(
        uploaded.map((a) => a.id),
        targetFolderId!
      );
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const targetId =
        activeCustomFolder && !BUILTIN_PARENTS[activeCustomFolder.id]
          ? activeCustomFolder.id
          : null;
      void uploadFilesToTargetFolder(e.dataTransfer.files, targetId);
    }
  };

  const getThumbSrc = (asset: MediaAsset) => {
    const base = asset.thumbUrl || asset.streamUrl;
    return mediaReloadKey > 0
      ? `${base}${base.includes('?') ? '&' : '?'}v=${mediaReloadKey}`
      : base;
  };

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      {/* Row 1: Search & Import Controls */}
      <div className="bin-toolbar">
        <div style={{ position: 'relative', flex: 1, display: 'flex', alignItems: 'center' }}>
          <Search size={12} color="#777" style={{ position: 'absolute', left: 8 }} />
          <input
            className="bin-search"
            style={{ paddingLeft: 24 }}
            placeholder="ค้นหาไฟล์ใน Project..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button
          className="btn-icon"
          style={{ width: 26, height: 26 }}
          onClick={onReloadFootage}
          disabled={reloadingFootage}
          title="โหลด Footage และ Thumbnail ใหม่ทั้งหมด"
        >
          <RefreshCw size={13} />
        </button>
        <button
          className="btn"
          style={{ padding: '4px 8px', fontSize: 11 }}
          onClick={onImportLocal}
          disabled={importing}
        >
          <FolderPlus size={13} />
          Import
        </button>
        <label
          className="btn"
          style={{ padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}
          title="อัปโหลดไฟล์สื่อจากเครื่อง"
        >
          <UploadCloud size={13} />
          Upload
          <input
            type="file"
            multiple
            accept="video/*,audio/*,image/*"
            data-testid="media-upload-input"
            style={{ display: 'none' }}
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                const targetId =
                  activeCustomFolder && !BUILTIN_PARENTS[activeCustomFolder.id]
                    ? activeCustomFolder.id
                    : null;
                void uploadFilesToTargetFolder(e.target.files, targetId);
                e.target.value = '';
              }
            }}
          />
        </label>
      </div>

      {/* Row 1.5: Category & Custom Folders */}
      <div
        className="bin-folder-tabs"
        style={{
          display: 'flex',
          gap: 4,
          padding: '4px 8px',
          borderBottom: '1px solid #262626',
          background: '#1a1a1a',
          flexWrap: 'wrap',
          alignItems: 'center',
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setBinMenu({ kind: 'area', x: e.clientX, y: e.clientY });
        }}
      >
        {(
          [
            { id: 'all', label: 'ทั้งหมด', icon: Folder, count: categoryCounts.all },
            { id: 'video', label: 'วิดีโอ', icon: Film, count: categoryCounts.video },
            { id: 'audio', label: 'เสียง/เพลง', icon: Music, count: categoryCounts.audio },
            { id: 'image', label: 'รูปภาพ', icon: ImageIcon, count: categoryCounts.image },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = categoryFilter === tab.id;
          return (
            <button
              key={tab.id}
              className={`btn ${active ? 'btn-primary' : ''}`}
              style={{
                padding: '2px 7px',
                fontSize: 10.5,
                gap: 4,
                opacity: tab.count === 0 && tab.id !== 'all' ? 0.55 : 1,
              }}
              onClick={() => setCategoryFilter(tab.id)}
              data-testid={`bin-folder-${tab.id}`}
            >
              <Icon size={11} />
              <span>{tab.label}</span>
              <span style={{ opacity: 0.75 }}>({tab.count})</span>
            </button>
          );
        })}

        {rootCustomFolders.map((folder) => {
          const active =
            categoryFilter === folder.id ||
            activeBreadcrumb.some((b, i) => i === 0 && b.id === folder.id);
          const isDragTarget = dragOverFolderId === folder.id;
          if (renamingFolderId === folder.id) {
            return (
              <form
                key={folder.id}
                onSubmit={(e) => {
                  e.preventDefault();
                  handleRenameFolder(folder.id, renameValue);
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}
              >
                <input
                  autoFocus
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setRenamingFolderId(null);
                      setRenameValue('');
                    }
                  }}
                  onBlur={() => handleRenameFolder(folder.id, renameValue)}
                  style={{
                    width: 88,
                    fontSize: 10.5,
                    padding: '2px 5px',
                    background: '#111',
                    color: '#fff',
                    border: '1px solid var(--accent)',
                    borderRadius: 4,
                  }}
                />
              </form>
            );
          }
          return (
            <button
              key={folder.id}
              className={`btn ${active ? 'btn-primary' : ''}`}
              style={{
                padding: '2px 7px',
                fontSize: 10.5,
                gap: 4,
                outline: isDragTarget ? '1.5px dashed var(--accent)' : undefined,
              }}
              onClick={() => setCategoryFilter(folder.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setBinMenu({ kind: 'folder', x: e.clientX, y: e.clientY, folder });
              }}
              onDragOver={(e) => {
                if (
                  e.dataTransfer.types.includes('application/x-cutpro-asset') ||
                  e.dataTransfer.types.includes('application/x-cutpro-assets') ||
                  e.dataTransfer.types.includes('Files')
                ) {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragOverFolderId(folder.id);
                }
              }}
              onDragLeave={() => {
                if (dragOverFolderId === folder.id) setDragOverFolderId(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDragOverFolderId(null);
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                  void uploadFilesToTargetFolder(e.dataTransfer.files, folder.id);
                  return;
                }
                const multiRaw = e.dataTransfer.getData('application/x-cutpro-assets');
                const singleId = e.dataTransfer.getData('application/x-cutpro-asset');
                let ids: string[] = [];
                if (multiRaw) {
                  try {
                    ids = JSON.parse(multiRaw);
                  } catch {}
                } else if (singleId) {
                  ids = [singleId];
                }
                if (ids.length > 0) assignAssetsToFolder(ids, folder.id);
              }}
              title="คลิกเพื่อดูไฟล์ · ลากไฟล์มาวางเพื่อย้ายเข้าโฟลเดอร์ · คลิกขวาเพื่อเปลี่ยนชื่อ/ลบ"
              data-testid={`bin-custom-folder-${folder.id}`}
            >
              <Folder size={11} color={active ? '#fff' : '#f59e0b'} />
              <span>{folder.name}</span>
              <span style={{ opacity: 0.75 }}>({categoryCounts[folder.id] || 0})</span>
            </button>
          );
        })}

        {creatingFolder && !creatingParentId ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleCreateFolder(newFolderName, null);
            }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}
          >
            <input
              autoFocus
              placeholder="ชื่อโฟลเดอร์..."
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setCreatingFolder(false);
                  setCreatingParentId(null);
                  setNewFolderName('');
                }
              }}
              data-testid="bin-new-folder-input"
              style={{
                width: 100,
                fontSize: 10.5,
                padding: '2px 6px',
                background: '#111',
                color: '#fff',
                border: '1px solid var(--accent)',
                borderRadius: 4,
              }}
            />
            <button
              type="submit"
              className="btn btn-primary"
              style={{ padding: '2px 6px', fontSize: 10.5 }}
              data-testid="bin-new-folder-submit"
            >
              สร้าง
            </button>
            <button
              type="button"
              className="btn-icon"
              style={{ width: 20, height: 20 }}
              onClick={() => {
                setCreatingFolder(false);
                setCreatingParentId(null);
                setNewFolderName('');
              }}
            >
              <X size={11} />
            </button>
          </form>
        ) : (
          <button
            className="btn"
            style={{ padding: '2px 7px', fontSize: 10.5, gap: 4, borderStyle: 'dashed' }}
            onClick={() => {
              setCreatingFolder(true);
              setCreatingParentId(null);
              setNewFolderName('');
            }}
            title="สร้างโฟลเดอร์ใหม่ (หรือคลิกขวา)"
            data-testid="bin-create-folder-btn"
          >
            <FolderPlus size={11} />
            <span>+ โฟลเดอร์</span>
          </button>
        )}
      </div>

      {/* Row 1.6: Breadcrumb & Subfolders when inside a custom folder */}
      {activeCustomFolder && (
        <div
          className="bin-subfolder-bar"
          style={{
            display: 'flex',
            gap: 4,
            padding: '4px 8px',
            borderBottom: '1px solid #262626',
            background: '#151515',
            flexWrap: 'wrap',
            alignItems: 'center',
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setBinMenu({ kind: 'area', x: e.clientX, y: e.clientY });
          }}
        >
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10.5, color: '#999', marginRight: 4 }}>
            {activeBreadcrumb.map((crumb, idx) => (
              <React.Fragment key={crumb.id}>
                {idx > 0 && <span style={{ opacity: 0.5 }}>/</span>}
                <button
                  className="btn"
                  style={{
                    padding: '1px 5px',
                    fontSize: 10.5,
                    background: crumb.id === activeCustomFolder.id ? '#2b2b2b' : 'transparent',
                    borderColor: crumb.id === activeCustomFolder.id ? '#444' : 'transparent',
                  }}
                  onClick={() => setCategoryFilter(crumb.id)}
                >
                  {crumb.name}
                </button>
              </React.Fragment>
            ))}
          </div>

          {activeSubfolders.map((sub) => {
            const isDragTarget = dragOverFolderId === sub.id;
            if (renamingFolderId === sub.id) {
              return (
                <form
                  key={sub.id}
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleRenameFolder(sub.id, renameValue);
                  }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}
                >
                  <input
                    autoFocus
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setRenamingFolderId(null);
                        setRenameValue('');
                      }
                    }}
                    onBlur={() => handleRenameFolder(sub.id, renameValue)}
                    style={{
                      width: 88,
                      fontSize: 10.5,
                      padding: '2px 5px',
                      background: '#111',
                      color: '#fff',
                      border: '1px solid var(--accent)',
                      borderRadius: 4,
                    }}
                  />
                </form>
              );
            }
            return (
              <button
                key={sub.id}
                className="btn"
                style={{
                  padding: '2px 7px',
                  fontSize: 10.5,
                  gap: 4,
                  outline: isDragTarget ? '1.5px dashed var(--accent)' : undefined,
                }}
                onClick={() => setCategoryFilter(sub.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setBinMenu({ kind: 'folder', x: e.clientX, y: e.clientY, folder: sub });
                }}
                onDragOver={(e) => {
                  if (
                    e.dataTransfer.types.includes('application/x-cutpro-asset') ||
                    e.dataTransfer.types.includes('application/x-cutpro-assets') ||
                    e.dataTransfer.types.includes('Files')
                  ) {
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverFolderId(sub.id);
                  }
                }}
                onDragLeave={() => {
                  if (dragOverFolderId === sub.id) setDragOverFolderId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragOverFolderId(null);
                  if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                    void uploadFilesToTargetFolder(e.dataTransfer.files, sub.id);
                    return;
                  }
                  const multiRaw = e.dataTransfer.getData('application/x-cutpro-assets');
                  const singleId = e.dataTransfer.getData('application/x-cutpro-asset');
                  let ids: string[] = [];
                  if (multiRaw) {
                    try {
                      ids = JSON.parse(multiRaw);
                    } catch {}
                  } else if (singleId) {
                    ids = [singleId];
                  }
                  if (ids.length > 0) assignAssetsToFolder(ids, sub.id);
                }}
                data-testid={`bin-subfolder-${sub.id}`}
              >
                <Folder size={11} color="#38bdf8" />
                <span>{sub.name}</span>
                <span style={{ opacity: 0.75 }}>({categoryCounts[sub.id] || 0})</span>
              </button>
            );
          })}

          {creatingFolder && creatingParentId === activeCustomFolder.id ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCreateFolder(newFolderName, activeCustomFolder.id);
              }}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}
            >
              <input
                autoFocus
                placeholder="ชื่อโฟลเดอร์ย่อย..."
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setCreatingFolder(false);
                    setCreatingParentId(null);
                    setNewFolderName('');
                  }
                }}
                data-testid="bin-new-subfolder-input"
                style={{
                  width: 110,
                  fontSize: 10.5,
                  padding: '2px 6px',
                  background: '#111',
                  color: '#fff',
                  border: '1px solid var(--accent)',
                  borderRadius: 4,
                }}
              />
              <button
                type="submit"
                className="btn btn-primary"
                style={{ padding: '2px 6px', fontSize: 10.5 }}
                data-testid="bin-new-subfolder-submit"
              >
                สร้าง
              </button>
              <button
                type="button"
                className="btn-icon"
                style={{ width: 20, height: 20 }}
                onClick={() => {
                  setCreatingFolder(false);
                  setCreatingParentId(null);
                  setNewFolderName('');
                }}
              >
                <X size={11} />
              </button>
            </form>
          ) : (
            <button
              className="btn"
              style={{ padding: '2px 7px', fontSize: 10.5, gap: 4, borderStyle: 'dashed' }}
              onClick={() => {
                setCreatingFolder(true);
                setCreatingParentId(activeCustomFolder.id);
                setNewFolderName('');
              }}
              title="สร้างโฟลเดอร์ย่อย (Subfolder)"
              data-testid="bin-create-subfolder-btn"
            >
              <FolderPlus size={11} />
              <span>+ โฟลเดอร์ย่อย</span>
            </button>
          )}
        </div>
      )}

      {/* Row 2: View Modes, Sort & Batch Add to Timeline */}
      {assets.length > 0 && (
        <div className="bin-subbar">
          <div className="bin-subbar-group">
            <button
              className={`btn bin-select-all-btn ${allSelected ? 'active' : ''}`}
              onClick={toggleSelectAll}
              title={allSelected ? 'ยกเลิกการเลือกทั้งหมด' : 'เลือก Footage ทั้งหมด'}
              data-testid="bin-select-all"
            >
              {allSelected ? <CheckSquare size={12} /> : <Square size={12} />}
              <span>
                {selectedInView.length > 0
                  ? `${selectedInView.length}/${sortedFiltered.length}`
                  : 'เลือกทั้งหมด'}
              </span>
            </button>

            <button
              className="btn btn-primary bin-batch-add-btn"
              onClick={handleBatchAddToTimeline}
              disabled={sortedFiltered.length === 0}
              title={
                selectedInView.length > 0
                  ? `นำเข้า ${selectedInView.length} คลิปที่เลือกลง Timeline เรียงตามลำดับ`
                  : `นำเข้าทั้ง ${sortedFiltered.length} คลิปลง Timeline เรียงตามลำดับ`
              }
              data-testid="bin-add-all-timeline"
            >
              <ListPlus size={13} />
              <span>
                {selectedInView.length > 0
                  ? `ลง Timeline (${selectedInView.length})`
                  : `ลง Timeline ทั้งหมด (${sortedFiltered.length})`}
              </span>
            </button>
          </div>

          <div className="bin-subbar-group">
            <button
              className={`btn ${hideUsed ? 'active' : ''}`}
              style={{ height: 22, fontSize: 10.5, padding: '0 7px' }}
              onClick={() => setHideUsed((v) => !v)}
              title="ซ่อน/แสดงไฟล์ที่วางลงไทม์ไลน์แล้ว"
            >
              {hideUsed ? 'แสดงทั้งหมด' : 'ซ่อนที่ใช้แล้ว'} · ยังไม่ใช้ {assets.filter((a) => !usedCounts[a.id]).length}
            </button>
            <div className="bin-sort-wrap" title="เรียงลำดับไฟล์">
              <ArrowUpDown size={11} color="#888" />
              <select
                className="bin-sort-select"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as BinSortMode)}
                aria-label="เรียงลำดับไฟล์"
                data-testid="bin-sort-select"
              >
                <option value="name-asc">ชื่อ A → Z</option>
                <option value="name-desc">ชื่อ Z → A</option>
                <option value="duration-asc">สั้น → ยาว</option>
                <option value="duration-desc">ยาว → สั้น</option>
                <option value="type">ประเภท</option>
                <option value="import">ลำดับ Import</option>
              </select>
            </div>

            <div className="bin-view-switch" role="group" aria-label="รูปแบบการแสดงผล">
              <button
                className={`btn-icon bin-view-btn ${viewMode === 'grid' ? 'active' : ''}`}
                onClick={() => setViewMode('grid')}
                title="มุมมองตาราง (ไอคอนใหญ่)"
                data-testid="bin-view-grid"
              >
                <LayoutGrid size={13} />
              </button>
              <button
                className={`btn-icon bin-view-btn ${viewMode === 'compact' ? 'active' : ''}`}
                onClick={() => setViewMode('compact')}
                title="มุมมองไอคอนเล็ก (กระชับ)"
                data-testid="bin-view-compact"
              >
                <Grid3x3 size={13} />
              </button>
              <button
                className={`btn-icon bin-view-btn ${viewMode === 'list' ? 'active' : ''}`}
                onClick={() => setViewMode('list')}
                title="มุมมองรายการ (List View)"
                data-testid="bin-view-list"
              >
                <List size={13} />
              </button>
            </div>
          </div>
        </div>
      )}

      {importProgress && (
        <div
          style={{
            padding: '6px 10px',
            background: '#172230',
            borderBottom: '1px solid var(--accent)',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: '#cfe6ff' }}>
            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '78%' }}>
              {importProgress.label}
            </span>
            <b>{importProgress.percent}%</b>
          </div>
          <div style={{ height: 5, background: '#0e1620', borderRadius: 3, overflow: 'hidden' }}>
            <div
              style={{
                width: `${importProgress.percent}%`,
                height: '100%',
                background: 'var(--accent)',
                transition: 'width 0.18s',
              }}
            />
          </div>
        </div>
      )}

      <div
        className="panel-body"
        style={{
          outline: dragOver ? '2px dashed var(--accent)' : 'none',
          outlineOffset: -6,
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setBinMenu({ kind: 'area', x: e.clientX, y: e.clientY });
        }}
      >
        {sortedFiltered.length === 0 ? (
          <div
            style={{
              height: '100%',
              minHeight: 180,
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
            <UploadCloud size={32} color="#555" />
            <div style={{ fontSize: 12.5, color: '#bbb' }}>
              {assets.length === 0 ? 'ยังไม่มีไฟล์สื่อในโปรเจกต์' : 'ไม่พบไฟล์ที่ค้นหา'}
            </div>
            {assets.length === 0 && (
              <>
                <div style={{ fontSize: 11, color: '#777', maxWidth: 260, lineHeight: 1.5 }}>
                  กดปุ่ม <b>Import</b> เพื่อเลือกไฟล์จาก Mac หรือ NAS (ไม่ต้องก๊อปปี้ไฟล์) หรือลากไฟล์มาวางที่นี่ได้เลย
                </div>
                <button className="btn btn-primary" onClick={onImportLocal} disabled={importing}>
                  <FolderPlus size={14} />
                  เลือกไฟล์จาก Mac / NAS
                </button>
              </>
            )}
          </div>
        ) : viewMode === 'list' ? (
          <div className="bin-list" data-testid="bin-list-view">
            <div className="bin-list-header">
              <span className="bin-list-col-check" />
              <span className="bin-list-col-num">#</span>
              <span className="bin-list-col-name">ชื่อไฟล์</span>
              <span className="bin-list-col-dur">ความยาว</span>
              <span className="bin-list-col-info">ขนาด / รายละเอียด</span>
              <span className="bin-list-col-actions" />
            </div>
            {sortedFiltered.map((asset, index) => {
              const isSelected = selectedIds.has(asset.id);
              return (
                <div
                  key={asset.id}
                  className={`bin-list-row ${isSelected ? 'selected' : ''} ${usedCounts[asset.id] ? 'used' : ''} ${timelineSelectedAssetIds.includes(asset.id) ? 'in-selection' : ''}`}
                  data-asset-id={asset.id}
                  draggable
                  onClick={(e) => handleItemClick(asset.id, e)}
                  onDragStart={(e) => handleDragStart(asset, e)}
                  onDoubleClick={() => (onOpenInSource ? onOpenInSource(asset) : onAddToTimeline(asset))}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    let ids: string[];
                    if (selectedIds.has(asset.id) && selectedInView.length > 1) {
                      ids = selectedInView.map((a) => a.id);
                    } else {
                      setSelectedIds(new Set([asset.id]));
                      setLastSelectedId(asset.id);
                      ids = [asset.id];
                    }
                    setBinMenu({ kind: 'asset', x: e.clientX, y: e.clientY, assetIds: ids });
                  }}
                  title={`${asset.name}\n${asset.path}\nคลิกเพื่อเลือก · Shift/Cmd+คลิก เลือกหลายไฟล์ · ดับเบิลคลิกหรือลากลง Timeline`}
                >
                  <button
                    className={`bin-row-check ${isSelected ? 'checked' : ''}`}
                    onClick={(e) => toggleSingleCheckbox(asset.id, e)}
                    title={isSelected ? 'ยกเลิกการเลือก' : 'เลือกไฟล์นี้'}
                  >
                    {isSelected ? <CheckSquare size={13} /> : <Square size={13} />}
                  </button>
                  <span className="bin-list-col-num">{index + 1}</span>
                  <div className="bin-list-col-name">
                    <div className="bin-list-thumb">
                      {asset.thumbUrl || asset.mediaType === 'image' ? (
                        <img
                          key={`${asset.id}_${mediaReloadKey}`}
                          src={getThumbSrc(asset)}
                          alt={asset.name}
                          draggable={false}
                          loading="lazy"
                        />
                      ) : asset.mediaType === 'audio' ? (
                        <Music size={14} color="#4cd4b0" />
                      ) : (
                        <Film size={14} color="#5aa3e6" />
                      )}
                    </div>
                    <span className={`bin-list-type-dot ${asset.mediaType}`} title={asset.mediaType} />
                    <span className="bin-list-filename">{asset.name}</span>
                    {usedCounts[asset.id] ? (
                      <span className="bin-used-badge" title={`อยู่บนไทม์ไลน์แล้ว ${usedCounts[asset.id]} คลิป`}>
                        ✓ ใช้แล้ว{usedCounts[asset.id] > 1 ? ` ×${usedCounts[asset.id]}` : ''}
                      </span>
                    ) : null}
                  </div>
                  <span className="bin-list-col-dur">{formatShortTime(asset.duration)}</span>
                  <span className="bin-list-col-info">
                    {asset.mediaType === 'audio'
                      ? formatFileSize(asset.size)
                      : `${asset.width}×${asset.height}${asset.fps ? ` · ${Math.round(asset.fps)}fps` : ''}`}
                  </span>
                  <div className="bin-list-col-actions">
                    <button
                      className="btn-icon"
                      style={{ width: 20, height: 20 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSaveToNasLibrary(asset);
                      }}
                      title="เก็บไฟล์นี้ลง NAS 03_Assets ไว้ใช้ในโปรเจกต์ถัดไป"
                    >
                      <BookmarkPlus size={12} />
                    </button>
                    <button
                      className="btn-icon"
                      style={{ width: 20, height: 20 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddToTimeline(asset);
                      }}
                      title="เพิ่มลง Timeline"
                    >
                      <Plus size={12} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div
            className={`bin-grid ${viewMode === 'compact' ? 'bin-grid-compact' : ''}`}
            data-testid={viewMode === 'compact' ? 'bin-compact-view' : 'bin-grid-view'}
          >
            {sortedFiltered.map((asset, index) => {
              const isSelected = selectedIds.has(asset.id);
              return (
                <div
                  key={asset.id}
                  className={`asset-card ${isSelected ? 'selected' : ''} ${viewMode === 'compact' ? 'compact' : ''} ${usedCounts[asset.id] ? 'used' : ''} ${timelineSelectedAssetIds.includes(asset.id) ? 'in-selection' : ''}`}
                  data-asset-id={asset.id}
                  draggable
                  onClick={(e) => handleItemClick(asset.id, e)}
                  onDragStart={(e) => handleDragStart(asset, e)}
                  onDoubleClick={() => (onOpenInSource ? onOpenInSource(asset) : onAddToTimeline(asset))}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    let ids: string[];
                    if (selectedIds.has(asset.id) && selectedInView.length > 1) {
                      ids = selectedInView.map((a) => a.id);
                    } else {
                      setSelectedIds(new Set([asset.id]));
                      setLastSelectedId(asset.id);
                      ids = [asset.id];
                    }
                    setBinMenu({ kind: 'asset', x: e.clientX, y: e.clientY, assetIds: ids });
                  }}
                  title={`${asset.name}\n${asset.path}\nคลิกเพื่อเลือก · Shift/Cmd+คลิก เลือกหลายไฟล์ · ดับเบิลคลิกหรือลากลง Timeline`}
                >
                  <div className="asset-thumb">
                    {asset.thumbUrl || asset.mediaType === 'image' ? (
                      <img
                        key={`${asset.id}_${mediaReloadKey}`}
                        src={getThumbSrc(asset)}
                        alt={asset.name}
                        draggable={false}
                        loading="lazy"
                      />
                    ) : asset.mediaType === 'audio' ? (
                      <Music size={viewMode === 'compact' ? 20 : 28} color="#4cd4b0" />
                    ) : (
                      <Film size={viewMode === 'compact' ? 20 : 28} color="#5aa3e6" />
                    )}
                    <button
                      className={`asset-select-check ${isSelected ? 'checked' : ''}`}
                      onClick={(e) => toggleSingleCheckbox(asset.id, e)}
                      title={isSelected ? 'ยกเลิกการเลือก' : 'เลือกไฟล์นี้'}
                    >
                      {isSelected ? <CheckSquare size={13} /> : <Square size={13} />}
                    </button>
                    <span className={`asset-type-pill ${asset.mediaType}`}>
                      {asset.mediaType}
                    </span>
                    <span className="asset-order-badge">#{index + 1}</span>
                    <span className="asset-badge">{formatShortTime(asset.duration)}</span>
                    {usedCounts[asset.id] ? (
                      <span className="asset-used-overlay" title={`อยู่บนไทม์ไลน์แล้ว ${usedCounts[asset.id]} คลิป`}>
                        ✓ ใช้แล้ว{usedCounts[asset.id] > 1 ? ` ×${usedCounts[asset.id]}` : ''}
                      </span>
                    ) : null}
                  </div>
                  <div className="asset-meta">
                    <div className="asset-name">{asset.name}</div>
                    <div className="asset-sub">
                      <span>
                        {asset.mediaType === 'audio'
                          ? formatFileSize(asset.size)
                          : `${asset.width}×${asset.height}`}
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                        {viewMode !== 'compact' && (
                          <button
                            className="btn-icon"
                            style={{ width: 20, height: 20 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              onSaveToNasLibrary(asset);
                            }}
                            title="เก็บไฟล์นี้ลง NAS 03_Assets ไว้ใช้ในโปรเจกต์ถัดไป"
                          >
                            <BookmarkPlus size={12} />
                          </button>
                        )}
                        <button
                          className="btn-icon"
                          style={{ width: 20, height: 20 }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddToTimeline(asset);
                          }}
                          title="เพิ่มลง Timeline"
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Project Bin Context Menu */}
      {binMenu && (
        <div
          className="context-menu"
          style={{
            left: Math.min(binMenu.x, window.innerWidth - 230),
            top: Math.min(binMenu.y, window.innerHeight - 260),
            zIndex: 1200,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {binMenu.kind === 'area' && (
            <>
              {activeCustomFolder && (
                <button
                  className="context-menu-item"
                  data-testid="bin-ctx-create-subfolder"
                  onClick={() => {
                    const pid = activeCustomFolder.id;
                    setBinMenu(null);
                    setCreatingFolder(true);
                    setCreatingParentId(pid);
                    setNewFolderName('');
                  }}
                >
                  <FolderPlus size={12} color="#38bdf8" />
                  <span>สร้างโฟลเดอร์ย่อยใน "{activeCustomFolder.name}"...</span>
                </button>
              )}
              <button
                className="context-menu-item"
                data-testid="bin-ctx-create-root-folder"
                onClick={() => {
                  setBinMenu(null);
                  setCreatingFolder(true);
                  setCreatingParentId(null);
                  setNewFolderName('');
                }}
              >
                <FolderPlus size={12} />
                <span>{activeCustomFolder ? 'สร้างโฟลเดอร์หลักใหม่...' : 'สร้างโฟลเดอร์ใหม่...'}</span>
              </button>
            </>
          )}

          {binMenu.kind === 'folder' && (
            <>
              <button
                className="context-menu-item"
                onClick={() => {
                  const f = binMenu.folder;
                  setBinMenu(null);
                  setCategoryFilter(f.id);
                  setCreatingFolder(true);
                  setCreatingParentId(f.id);
                  setNewFolderName('');
                }}
              >
                <FolderPlus size={12} />
                <span>สร้างโฟลเดอร์ย่อย (Subfolder)...</span>
              </button>
              <button
                className="context-menu-item"
                onClick={() => {
                  const f = binMenu.folder;
                  setBinMenu(null);
                  setRenamingFolderId(f.id);
                  setRenameValue(f.name);
                }}
              >
                <Pencil size={12} />
                <span>เปลี่ยนชื่อโฟลเดอร์</span>
              </button>
              <button
                className="context-menu-item danger"
                onClick={() => {
                  const fid = binMenu.folder.id;
                  setBinMenu(null);
                  handleDeleteFolder(fid);
                }}
              >
                <Trash2 size={12} />
                <span>ลบโฟลเดอร์</span>
              </button>
            </>
          )}

          {binMenu.kind === 'asset' && (
            <>
              <div
                style={{
                  padding: '4px 10px',
                  fontSize: 10,
                  color: '#888',
                  borderBottom: '1px solid #2b2b2b',
                }}
              >
                ย้ายไปโฟลเดอร์ ({binMenu.assetIds.length} ไฟล์)
              </div>
              {flattenedCustomFolders.map(({ folder: f, depth }) => (
                <button
                  key={f.id}
                  className="context-menu-item"
                  style={{ paddingLeft: 10 + depth * 12 }}
                  onClick={() => {
                    const ids = binMenu.assetIds;
                    setBinMenu(null);
                    assignAssetsToFolder(ids, f.id);
                  }}
                >
                  <Folder size={12} color={depth > 0 ? '#38bdf8' : '#f59e0b'} />
                  <span>{depth > 0 ? `↳ ${f.name}` : f.name}</span>
                </button>
              ))}
              {binMenu.assetIds.some((id) => Boolean(folderMap[id])) && (
                <button
                  className="context-menu-item"
                  onClick={() => {
                    const ids = binMenu.assetIds;
                    setBinMenu(null);
                    assignAssetsToFolder(ids, null);
                  }}
                >
                  <X size={12} />
                  <span>นำออกจากโฟลเดอร์</span>
                </button>
              )}
              <button
                className="context-menu-item"
                onClick={() => {
                  setBinMenu(null);
                  setCreatingFolder(true);
                  setNewFolderName('');
                }}
              >
                <FolderPlus size={12} />
                <span>+ สร้างโฟลเดอร์ใหม่...</span>
              </button>
              <div style={{ height: 1, background: '#2b2b2b', margin: '4px 0' }} />
              <button
                className="context-menu-item danger"
                data-testid="bin-ctx-delete-assets"
                onClick={() => {
                  const ids = binMenu.assetIds;
                  setBinMenu(null);
                  handleDeleteAssets(ids);
                }}
              >
                <Trash2 size={12} />
                <span>
                  {binMenu.assetIds.length > 1
                    ? `ลบ Footage ที่เลือก (${binMenu.assetIds.length} ไฟล์)`
                    : 'ลบ Footage'}
                </span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
