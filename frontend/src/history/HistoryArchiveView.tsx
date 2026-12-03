import { useMemo, useRef, useState } from 'react';
import { getCachedAsset } from '../contracts/assetManifest';
import type { BranchSummary, StoryBlock } from '../contracts/public';
import {
  IconBranch,
  IconClose,
  IconDownload,
  IconEdit,
  IconEye,
  IconSeal,
  IconSearch
} from '../design/icons';
import { getDesktopBridge } from '../platform/desktopWindow';
import { usePreserveScroll } from '../platform/usePreserveScroll';
import type { GameSessionController } from '../session/useGameSession';
import '../play/play.css';

interface HistoryArchiveViewProps {
  session: GameSessionController;
  active?: boolean;
}

interface BranchTreeNode {
  branch: BranchSummary;
  depth: number;
  parentLabel: string | null;
}

function buildBranchTree(branches: BranchSummary[]): BranchTreeNode[] {
  const byId = new Map(branches.map((b) => [b.branch_id, b]));
  const childrenMap = new Map<string | null, BranchSummary[]>();
  for (const br of branches) {
    const parentKey =
      br.parent_branch_id && byId.has(br.parent_branch_id) ? br.parent_branch_id : null;
    const list = childrenMap.get(parentKey) ?? [];
    list.push(br);
    childrenMap.set(parentKey, list);
  }

  const ordered: BranchTreeNode[] = [];
  const visited = new Set<string>();

  const walk = (parentId: string | null, depth: number) => {
    const kids = childrenMap.get(parentId) ?? [];
    for (const br of kids) {
      if (visited.has(br.branch_id)) continue;
      visited.add(br.branch_id);
      ordered.push({
        branch: br,
        depth: Math.min(4, depth),
        parentLabel: parentId ? (byId.get(parentId)?.label ?? null) : null
      });
      walk(br.branch_id, depth + 1);
    }
  };

  walk(null, 0);
  // Fallback for any cyclic/orphan edge case
  for (const br of branches) {
    if (!visited.has(br.branch_id)) {
      ordered.push({ branch: br, depth: 0, parentLabel: null });
    }
  }
  return ordered;
}

interface TurnAnchorItem {
  turnId: string;
  turnNum: number;
  sceneKey: string;
  sceneHeader: string;
  excerpt: string;
  fullText: string;
  searchHaystack: string;
}

const TOTAL_CG_SLOTS = 7;

/**
 * 旧卷 — Clean consumer archive for Branch Tree, Chapter-Grouped Searchable Backtrack,
 * Turn Revision, 7-Slot Seen CG Gallery (strictly zero-spoiler R17), and Novel Export.
 */
export function HistoryArchiveView({ session, active = true }: HistoryArchiveViewProps) {
  const { snapshot, branches, manifest, blocks, busy } = session;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const { recordScroll } = usePreserveScroll(scrollRef, active);
  const [previewBranchId, setPreviewBranchId] = useState<string | null>(null);
  const [previewBlocks, setPreviewBlocks] = useState<StoryBlock[] | null>(null);
  const [editingTurnId, setEditingTurnId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [newestFirst, setNewestFirst] = useState(true);

  const branchTree = useMemo(() => buildBranchTree(branches), [branches]);

  const turnAnchors = useMemo<TurnAnchorItem[]>(() => {
    if (!snapshot) return [];
    const list: TurnAnchorItem[] = [];
    const byTurn = new Map<
      string,
      {
        turnNum: number;
        sceneKey: string;
        sceneHeader: string;
        firstText: string;
        allTexts: string[];
      }
    >();

    let curDate = snapshot.scene.lunar_date || '早春';
    let curLocation = snapshot.scene.location_label || '京师';
    let seqNum = 0;

    for (const b of blocks) {
      if (b.kind === 'scene_break' && b.scene_meta) {
        curDate = b.scene_meta.lunar_date || curDate;
        curLocation = b.scene_meta.location_label || curLocation;
        continue;
      }
      if (b.kind === 'narration' || b.kind === 'dialogue' || b.kind === 'player_action') {
        const existing = byTurn.get(b.turn_id);
        const line =
          b.kind === 'dialogue' && b.speaker
            ? `${b.speaker.display_name}：${b.text}`
            : b.kind === 'player_action'
              ? `方知宥：${b.text}`
              : b.text;
        if (!existing) {
          seqNum += 1;
          const sceneHeader = `${curDate} · ${curLocation}`;
          byTurn.set(b.turn_id, {
            turnNum: seqNum,
            sceneKey: sceneHeader,
            sceneHeader,
            firstText: b.text,
            allTexts: [line]
          });
        } else {
          existing.allTexts.push(line);
        }
      }
    }

    for (const [turnId, info] of byTurn.entries()) {
      const compact = info.firstText.replace(/\s+/g, ' ').trim();
      list.push({
        turnId,
        turnNum: info.turnNum,
        sceneKey: info.sceneKey,
        sceneHeader: info.sceneHeader,
        excerpt: compact.length > 56 ? `${compact.slice(0, 56)}…` : compact,
        fullText: info.firstText,
        searchHaystack: `${info.sceneHeader} ${info.allTexts.join(' ')}`.toLowerCase()
      });
    }
    return list;
  }, [blocks, snapshot]);

  const groupedAnchors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? turnAnchors.filter((item) => item.searchHaystack.includes(q))
      : turnAnchors;
    const ordered = newestFirst ? [...filtered].reverse() : filtered;

    const groups: Array<{ sceneHeader: string; items: TurnAnchorItem[] }> = [];
    for (const item of ordered) {
      const last = groups[groups.length - 1];
      if (last && last.sceneHeader === item.sceneHeader) {
        last.items.push(item);
      } else {
        groups.push({ sceneHeader: item.sceneHeader, items: [item] });
      }
    }
    return { groups, matchCount: ordered.length };
  }, [turnAnchors, searchQuery, newestFirst]);

  if (!snapshot) {
    return (
      <div className="page-scroll-shell mac-scroll">
        <div className="page-container">
          <div className="page-head">
            <div>
              <h1 className="page-title">旧卷</h1>
              <p className="page-subtitle">暂无游玩记录</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const handlePreviewBranch = async (branchId: string) => {
    setPreviewBranchId(branchId);
    const page = await session.runtime.getHistory(snapshot.campaign_id, branchId);
    setPreviewBlocks(page.blocks);
  };

  const handleActivateBranch = async (branchId: string) => {
    const ok = await session.dispatchCommand('activate_branch', { branch_id: branchId });
    if (ok) {
      setPreviewBranchId(null);
      setPreviewBlocks(null);
      session.showToast('已切换分支');
      session.setSection('play');
    }
  };

  const handleBacktrack = async (turnId: string) => {
    const ok = await session.dispatchCommand('backtrack_to_turn', { turn_id: turnId });
    if (ok) {
      session.showToast('已从该节点另起支线');
      session.setSection('play');
    }
  };

  const handleDownloadNovel = async () => {
    const md = await session.exportNovelMd();
    if (!md) return;
    const defaultName = `雪落无声_${snapshot.branch_label}.md`;
    const desktop = getDesktopBridge();
    if (desktop?.files) {
      const res = await desktop.files.saveText({
        title: '导出小说文稿',
        defaultName,
        content: md,
        filters: [{ name: 'Markdown 文稿', extensions: ['md', 'txt'] }]
      });
      if (!res.canceled) {
        session.showToast('已导出小说文稿');
      }
      return;
    }
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = defaultName;
    a.click();
    URL.revokeObjectURL(url);
    session.showToast('已导出小说文稿');
  };

  const seenCgCount = snapshot.seen_cg_asset_ids.length;
  const lockedSlotCount = Math.max(0, TOTAL_CG_SLOTS - seenCgCount);

  return (
    <div ref={scrollRef} className="page-scroll-shell mac-scroll" onScroll={recordScroll}>
      <div className="page-container">
        <div className="page-head archive-page-head">
          <div>
            <h1 className="page-title hide-on-mobile">旧卷</h1>
            <p className="page-subtitle">当前脉络：{snapshot.branch_label}</p>
          </div>
          <button type="button" className="btn btn-ghost" onClick={() => void handleDownloadNovel()}>
            <IconDownload size={14} />
            <span>导出小说</span>
          </button>
        </div>

        {/* Curated Dark-Pine CG Exhibition Shelf — Featured at top to reward exploration (R17 zero-spoiler) */}
        <section className="archive-gallery-showcase" aria-label="画卷图鉴">
          <div className="archive-gallery-head">
            <div className="archive-gallery-title-group">
              <span className="cinnabar-seal-mark" style={{ width: 24, height: 24, fontSize: 9.5 }}>
                <span>画</span>
                <span>卷</span>
              </span>
              <div>
                <h2 className="archive-gallery-heading">画卷图鉴</h2>
                <p className="archive-gallery-sub">亲历关键瞬间后自动收录，点击可展卷细赏</p>
              </div>
            </div>
            <div className="archive-gallery-progress">
              <span className="archive-gallery-count tabular">
                已启 <strong>{seenCgCount}</strong> / {TOTAL_CG_SLOTS} 卷
              </span>
              <div className="archive-gallery-meter" aria-hidden="true">
                <span
                  className="archive-gallery-meter-fill"
                  style={{ width: `${Math.min(100, Math.round((seenCgCount / TOTAL_CG_SLOTS) * 100))}%` }}
                />
              </div>
            </div>
          </div>

          <div className="cg-gallery-grid">
            {snapshot.seen_cg_asset_ids.map((assetId, idx) => {
              const asset = getCachedAsset(manifest, assetId);
              if (!asset) return null;
              return (
                <button
                  key={assetId}
                  type="button"
                  className="cg-thumb-card"
                  onClick={() => session.setGalleryCgAssetId(assetId)}
                  aria-label={`放大第 ${idx + 1} 幅已收录画卷`}
                >
                  <span className="hui-corner hui-corner-tl" />
                  <span className="hui-corner hui-corner-tr" />
                  <span className="hui-corner hui-corner-bl" />
                  <span className="hui-corner hui-corner-br" />
                  <img
                    src={asset.url}
                    alt=""
                    className="cg-thumb-img"
                    style={{
                      objectPosition: `${Math.round(asset.focal_x * 100)}% ${Math.round(asset.focal_y * 100)}%`
                    }}
                  />
                </button>
              );
            })}

            {Array.from({ length: lockedSlotCount }).map((_, idx) => (
              <div
                key={`unseen_slot_${idx}`}
                className="cg-thumb-placeholder"
                aria-hidden="true"
              >
                <IconSeal size={17} />
                <span>待启之卷</span>
              </div>
            ))}
          </div>
        </section>

        <section className="mac-section">
          <h2 className="mac-section-title">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <IconBranch size={16} />
              故事分支
              <span className="archive-count-note tabular">（{branches.length} 支）</span>
            </span>
          </h2>
          <div className="mac-group">
            {branchTree.map(({ branch: br, depth, parentLabel }) => {
              const isViewing = previewBranchId === br.branch_id;
              return (
                <div key={br.branch_id} className="mac-row">
                  <div
                    className="mac-row-info branch-tree-cell"
                    style={depth > 0 ? { paddingLeft: depth * 18 } : undefined}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {depth > 0 && <span className="branch-tree-elbow" aria-hidden="true" />}
                      <span className="mac-row-label">{br.label}</span>
                      {br.is_active && <span className="branch-badge is-active">当前</span>}
                      {!br.is_active && isViewing && (
                        <span className="branch-badge is-preview">预览</span>
                      )}
                    </div>
                    {parentLabel && (
                      <span className="mac-row-desc" style={depth > 0 ? { paddingLeft: 18 } : undefined}>
                        分自「{parentLabel}」
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => void handlePreviewBranch(br.branch_id)}
                    >
                      <IconEye size={14} />
                      <span>预览</span>
                    </button>
                    {!br.is_active && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busy}
                        onClick={() => void handleActivateBranch(br.branch_id)}
                      >
                        切换
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {previewBranchId && previewBlocks && (
            <div className="mac-group" style={{ padding: '14px 18px' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 10
                }}
              >
                <span className="mac-row-label">分支预览</span>
                <button
                  type="button"
                  className="btn btn-subtle"
                  onClick={() => {
                    setPreviewBranchId(null);
                    setPreviewBlocks(null);
                  }}
                >
                  收起
                </button>
              </div>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  maxHeight: 240,
                  overflowY: 'auto'
                }}
              >
                {previewBlocks.slice(-6).map((b) => (
                  <p
                    key={b.block_id}
                    style={{
                      margin: 0,
                      fontFamily: 'var(--font-reader)',
                      fontSize: 14.5,
                      lineHeight: 1.75,
                      color: 'var(--ink-body)'
                    }}
                  >
                    {b.speaker ? `${b.speaker.display_name}：` : ''}
                    {b.text}
                  </p>
                ))}
              </div>
            </div>
          )}
        </section>

        {turnAnchors.length > 0 && (
          <section className="mac-section">
            <div className="archive-section-bar">
              <h2 className="mac-section-title">
                回溯节点
                <span className="archive-count-note tabular">
                  （{searchQuery.trim() ? `${groupedAnchors.matchCount} / ` : ''}
                  {turnAnchors.length} 段）
                </span>
              </h2>
              <div className="archive-filter-controls">
                <div className="archive-search-box">
                  <IconSearch size={14} />
                  <input
                    type="text"
                    className="archive-search-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="检索对白、地点或日期…"
                    aria-label="检索历史回溯节点"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className="archive-search-clear"
                      onClick={() => setSearchQuery('')}
                      aria-label="清空搜索"
                    >
                      <IconClose size={12} />
                    </button>
                  )}
                </div>
                <div className="segmented-control" role="tablist" aria-label="排序方式">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={newestFirst}
                    className={`segmented-btn ${newestFirst ? 'is-active' : ''}`}
                    onClick={() => setNewestFirst(true)}
                  >
                    最新
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!newestFirst}
                    className={`segmented-btn ${!newestFirst ? 'is-active' : ''}`}
                    onClick={() => setNewestFirst(false)}
                  >
                    正序
                  </button>
                </div>
              </div>
            </div>

            {groupedAnchors.groups.length === 0 ? (
              <div className="mac-group">
                <div className="mac-row">
                  <div className="mac-row-info">
                    <span className="mac-row-desc">未找到包含「{searchQuery}」的历史段落。</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mac-group">
                {groupedAnchors.groups.map((grp, gIdx) => (
                  <div key={`${grp.sceneHeader}_${gIdx}`} className="archive-chapter-group">
                    <div className="archive-chapter-header tabular">{grp.sceneHeader}</div>
                    {grp.items.map((item) => {
                      const isEditing = editingTurnId === item.turnId;
                      return (
                        <div key={item.turnId} className="archive-turn-row">
                          <div className="archive-turn-head">
                            <div className="mac-row-info">
                              <div className="archive-turn-title-line">
                                <span className="archive-turn-num tabular">#{item.turnNum}</span>
                                <span
                                  className="mac-row-label"
                                  style={{ fontFamily: 'var(--font-reader)' }}
                                >
                                  {item.excerpt}
                                </span>
                              </div>
                            </div>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button
                                type="button"
                                className="btn btn-subtle"
                                disabled={busy}
                                onClick={() => {
                                  if (isEditing) {
                                    setEditingTurnId(null);
                                    setEditDraft('');
                                  } else {
                                    setEditingTurnId(item.turnId);
                                    setEditDraft(item.fullText);
                                  }
                                }}
                              >
                                <IconEdit size={13} />
                                <span>{isEditing ? '收起' : '改写'}</span>
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost"
                                disabled={busy}
                                onClick={() => void handleBacktrack(item.turnId)}
                              >
                                回到此处
                              </button>
                            </div>
                          </div>

                          {isEditing && (
                            <div className="archive-edit-drawer">
                              <textarea
                                className="archive-edit-textarea"
                                value={editDraft}
                                onChange={(e) => setEditDraft(e.target.value)}
                                aria-label="修改该段内容"
                              />
                              <div className="archive-edit-actions">
                                <button
                                  type="button"
                                  className="btn btn-subtle"
                                  disabled={busy}
                                  onClick={() => {
                                    setEditingTurnId(null);
                                    setEditDraft('');
                                  }}
                                >
                                  取消
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost"
                                  disabled={busy || editDraft.trim().length === 0}
                                  onClick={() =>
                                    void session
                                      .reviseExpression(item.turnId, editDraft)
                                      .then((ok) => {
                                        if (ok) {
                                          setEditingTurnId(null);
                                          setEditDraft('');
                                        }
                                      })
                                  }
                                >
                                  仅润色文字
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-primary"
                                  disabled={busy || editDraft.trim().length === 0}
                                  onClick={() =>
                                    void session.editFact(item.turnId, editDraft).then((ok) => {
                                      if (ok) {
                                        setEditingTurnId(null);
                                        setEditDraft('');
                                      }
                                    })
                                  }
                                >
                                  改写事实并另开支线
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

      </div>
    </div>
  );
}
