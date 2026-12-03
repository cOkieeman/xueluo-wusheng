import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getCachedAsset } from '../contracts/assetManifest';
import {
  IconBookOpen,
  IconCheck,
  IconClose,
  IconEdit,
  IconKey,
  IconScroll,
  IconTrash
} from '../design/icons';
import { triggerHaptic } from '../platform/bridge';
import { SnowCanvas } from '../presentation/SnowCanvas';
import type { GameSessionController } from '../session/useGameSession';
import './shell.css';

interface TitleViewProps {
  session: GameSessionController;
  active?: boolean;
}

function formatRelativeUpdatedAt(iso?: string): string | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts) || ts < Date.UTC(2020, 0, 1)) return null;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay === 1) return '昨天';
  if (diffDay < 7) return `${diffDay} 天前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

/**
 * 卷首 — Full-Bleed Cinematic Game Cover (PC Widescreen + Mobile Vertical Plaque).
 * Lets cg_01 oil artwork lead from pixel zero with live drifting early-spring snow;
 * save-slot management & developer checkpoints live in an on-demand frosted drawer
 * so the cover stays 100% film-frame immersive with zero SaaS-table clutter.
 */
export function TitleView({ session, active = true }: TitleViewProps) {
  const {
    manifest,
    snapshot,
    campaigns,
    busy,
    prefs,
    modelConfig,
    startNewCampaign,
    loadCampaign,
    renameCampaign,
    deleteCampaign,
    setSection
  } = session;

  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const [savesOpen, setSavesOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (renamingId) {
      renameInputRef.current?.focus({ preventScroll: true });
      renameInputRef.current?.select();
    }
  }, [renamingId]);

  useEffect(() => {
    if (!savesOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSavesOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [savesOpen]);

  const heroArt = getCachedAsset(manifest, 'cg_01');
  const needsModelSetup =
    session.engineKind === 'real_local_engine' && modelConfig && !modelConfig.has_api_key;

  const visibleCampaigns = useMemo(() => {
    const filtered = prefs.developerMode
      ? campaigns
      : campaigns.filter((c) => !/^(开发检查点|S0\d)/.test(c.title));
    return [...filtered].sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  }, [campaigns, prefs.developerMode]);

  const recentDesktopSaves = visibleCampaigns.slice(0, 2);

  const submitRename = async (campaignId: string) => {
    const clean = renameDraft.trim();
    if (!clean) return;
    const ok = await renameCampaign(campaignId, clean);
    if (ok) {
      setRenamingId(null);
      setRenameDraft('');
    }
  };

  const confirmDelete = async (campaignId: string) => {
    const ok = await deleteCampaign(campaignId);
    if (ok) {
      setConfirmDeleteId(null);
      triggerHaptic('warning');
    }
  };

  const handlePrimaryPlay = () => {
    triggerHaptic('medium');
    if (snapshot) {
      setSection('play');
    } else if (visibleCampaigns.length > 0) {
      void loadCampaign(visibleCampaigns[0].campaign_id, true);
    } else {
      void startNewCampaign({ opening_mode: 'read_intro' });
    }
  };

  const primaryLabel = snapshot
    ? '续写旧卷'
    : visibleCampaigns.length > 0
      ? '续写旧卷'
      : '启卷入京';

  const activeProgressText = snapshot
    ? `${snapshot.scene.location_label} · ${snapshot.scene.lunar_date} · ${snapshot.scene.time_of_day}`
    : visibleCampaigns[0]
      ? `${visibleCampaigns[0].scene.location_label} · ${visibleCampaigns[0].scene.lunar_date}`
      : null;

  return (
    <div className="title-cover">
      {/* Full-bleed oil artwork backdrop with atmospheric ink-pine sweep */}
      <div className="title-cover-bg" aria-hidden="true">
        {heroArt && <img src={heroArt.url} alt="" className="title-cover-art" draggable={false} />}
        <div className="title-cover-vignette" />
        <SnowCanvas intensity="light" disabled={prefs.reducedMotion || !active} />
      </div>

      {/* Classical four-corner mounting hairline */}
      <div className="title-cover-frame" aria-hidden="true">
        <span className="hui-corner hui-corner-tl" />
        <span className="hui-corner hui-corner-tr" />
        <span className="hui-corner hui-corner-bl" />
        <span className="hui-corner hui-corner-br" />
      </div>

      {/* Main foreground layout (Left editorial column on PC; vertical plaque top-left + bottom dock on Mobile) */}
      <div className="title-cover-content">
        <header className="title-cover-brand">
          <div className="title-brand-seal-line">
            <span className="cinnabar-seal-mark" aria-hidden="true">
              <span>哀</span>
              <span>鸿</span>
            </span>
            <span className="title-era-text">顺治六年 · 早春北京</span>
          </div>

          <h1 className="title-cover-heading">雪落无声</h1>
          <p className="title-cover-epigraph">永定门外暮寒，一卷旧稿，四年别离。</p>
        </header>

        <div className="title-cover-actions-area">
          {activeProgressText && (
            <div className="title-resume-whisper tabular">
              <span className="title-resume-dot" aria-hidden="true" />
              <span>{activeProgressText}</span>
            </div>
          )}

          <div className="title-cta-primary-row">
            <button
              type="button"
              className="btn btn-brass title-primary-cta"
              disabled={busy}
              onClick={handlePrimaryPlay}
            >
              <IconBookOpen size={16} />
              <span>{primaryLabel}</span>
            </button>

            <button
              type="button"
              className="title-btn-dark-ghost"
              disabled={busy}
              onClick={() => {
                triggerHaptic('light');
                void startNewCampaign({ opening_mode: 'read_intro' });
              }}
            >
              开始新局
            </button>

            <button
              type="button"
              className="title-btn-dark-ghost title-skip-desktop"
              disabled={busy}
              onClick={() => {
                triggerHaptic('light');
                void startNewCampaign({ opening_mode: 'skip_intro', dev_checkpoint_id: 'S01_GATE' });
              }}
            >
              跳过导语
            </button>

            <button
              type="button"
              className="title-btn-dark-ghost title-saves-trigger"
              onClick={() => {
                triggerHaptic('light');
                setSavesOpen(true);
              }}
            >
              <IconScroll size={15} />
              <span>
                择卷读档{visibleCampaigns.length > 0 ? `（${visibleCampaigns.length}）` : ''}
              </span>
            </button>
          </div>

          {needsModelSetup && (
            <button
              type="button"
              className="title-api-hint-btn"
              onClick={() => setSection('settings')}
            >
              <IconKey size={14} />
              <span>尚未配置模型 · 前往填写 API</span>
            </button>
          )}

          {/* PC-only discreet recent saves dock (keeps full-bleed composition unbroken) */}
          {recentDesktopSaves.length > 0 && (
            <div className="title-desktop-saves" aria-label="近期手卷">
              <div className="title-desktop-saves-head">
                <span>近期手卷</span>
                <button
                  type="button"
                  className="title-desktop-more-btn"
                  onClick={() => setSavesOpen(true)}
                >
                  全部 {visibleCampaigns.length} 份{prefs.developerMode ? ' · 调试入口' : ''}
                </button>
              </div>
              <div className="title-desktop-save-list">
                {recentDesktopSaves.map((camp) => {
                  const isCurrent = snapshot?.campaign_id === camp.campaign_id;
                  const rel = formatRelativeUpdatedAt(camp.updated_at);
                  return (
                    <button
                      key={camp.campaign_id}
                      type="button"
                      className={`title-desktop-save-item ${isCurrent ? 'is-current' : ''}`}
                      disabled={busy}
                      onClick={() => void loadCampaign(camp.campaign_id, true)}
                    >
                      <div className="title-desktop-save-main">
                        <span className="title-desktop-save-title">
                          {camp.title}
                          {isCurrent && <span className="title-save-cur-tag">当前</span>}
                        </span>
                        <span className="title-desktop-save-meta tabular">
                          {camp.scene.lunar_date} · {camp.scene.location_label}
                          {rel ? ` · ${rel}` : ''}
                        </span>
                      </div>
                      <span className="title-desktop-save-go">续读</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {recentDesktopSaves.length === 0 && prefs.developerMode && (
            <button
              type="button"
              className="title-desktop-more-btn"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => setSavesOpen(true)}
            >
              打开场景调试入口（S01–S03）
            </button>
          )}
        </div>
      </div>

      {/* Frosted Save Library & Developer Checkpoints Sheet (portaled to body above all nav bars) */}
      {savesOpen &&
        createPortal(
          <div
            className="title-saves-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="择卷读档"
            onClick={() => setSavesOpen(false)}
          >
            <div className="title-saves-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="title-saves-sheet-head">
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                <span className="cinnabar-seal-mark" style={{ width: 22, height: 22, fontSize: 9 }}>
                  <span>卷</span>
                </span>
                <h2 className="title-saves-sheet-title">择卷读档</h2>
                {visibleCampaigns.length > 0 && (
                  <span className="title-section-note tabular">{visibleCampaigns.length} 份</span>
                )}
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setSavesOpen(false)}
                aria-label="关闭存档册"
              >
                <IconClose size={18} />
              </button>
            </div>

            <div className="title-saves-sheet-body mac-scroll">
              <div className="title-sheet-quick-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ flex: 1 }}
                  disabled={busy}
                  onClick={() => {
                    setSavesOpen(false);
                    void startNewCampaign({ opening_mode: 'read_intro' });
                  }}
                >
                  <IconBookOpen size={15} />
                  <span>从序言新开一局</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={busy}
                  onClick={() => {
                    setSavesOpen(false);
                    void startNewCampaign({ opening_mode: 'skip_intro', dev_checkpoint_id: 'S01_GATE' });
                  }}
                >
                  跳过导语
                </button>
              </div>

              {visibleCampaigns.length === 0 ? (
                <div className="mac-group">
                  <div className="mac-row">
                    <div className="mac-row-info">
                      <span className="mac-row-label">暂无本地手卷</span>
                      <span className="mac-row-desc">点击上方「从序言新开一局」，步入顺治六年的永定门。</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mac-group">
                  {visibleCampaigns.map((camp) => {
                    const isRenaming = renamingId === camp.campaign_id;
                    const isConfirmingDelete = confirmDeleteId === camp.campaign_id;
                    return (
                      <div key={camp.campaign_id} className="mac-row">
                        {isRenaming ? (
                          <form
                            className="save-rename-form"
                            onSubmit={(e) => {
                              e.preventDefault();
                              void submitRename(camp.campaign_id);
                            }}
                          >
                            <input
                              ref={renameInputRef}
                              type="text"
                              className="mac-input"
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  setRenamingId(null);
                                  setRenameDraft('');
                                }
                              }}
                              aria-label="存档新名称"
                            />
                            <button
                              type="submit"
                              className="btn btn-primary"
                              style={{ minHeight: 34, padding: '0 12px' }}
                              disabled={busy || renameDraft.trim().length === 0}
                            >
                              <IconCheck size={14} />
                              <span>保存</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn-subtle"
                              style={{ minHeight: 34, padding: '0 10px' }}
                              onClick={() => {
                                setRenamingId(null);
                                setRenameDraft('');
                              }}
                            >
                              <IconClose size={14} />
                              <span>取消</span>
                            </button>
                          </form>
                        ) : (
                          <>
                            <div className="mac-row-info">
                              <span className="mac-row-label save-title-line">
                                <span>{camp.title}</span>
                                {snapshot?.campaign_id === camp.campaign_id && (
                                  <span className="save-active-pill">当前</span>
                                )}
                              </span>
                              <span className="mac-row-desc tabular">
                                {camp.scene.lunar_date} · {camp.scene.time_of_day} ·{' '}
                                {camp.scene.location_label}
                                {(() => {
                                  const rel = formatRelativeUpdatedAt(camp.updated_at);
                                  return rel ? ` · ${rel}` : '';
                                })()}
                              </span>
                            </div>
                            <div className="save-row-actions">
                              {isConfirmingDelete ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-cinnabar"
                                    style={{ minHeight: 32, padding: '0 11px', fontSize: 12.5 }}
                                    disabled={busy}
                                    onClick={() => void confirmDelete(camp.campaign_id)}
                                  >
                                    确认删除
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-subtle"
                                    style={{ minHeight: 32, padding: '0 10px', fontSize: 12.5 }}
                                    onClick={() => setConfirmDeleteId(null)}
                                  >
                                    取消
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    disabled={busy}
                                    onClick={() => {
                                      setConfirmDeleteId(null);
                                      setRenamingId(camp.campaign_id);
                                      setRenameDraft(camp.title);
                                    }}
                                    aria-label="重命名存档"
                                    title="重命名"
                                  >
                                    <IconEdit size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    disabled={busy}
                                    onClick={() => {
                                      setRenamingId(null);
                                      setConfirmDeleteId(camp.campaign_id);
                                    }}
                                    aria-label="删除存档"
                                    title="删除"
                                  >
                                    <IconTrash size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-ghost"
                                    disabled={busy}
                                    onClick={() => {
                                      setSavesOpen(false);
                                      triggerHaptic('light');
                                      void loadCampaign(camp.campaign_id, true);
                                    }}
                                  >
                                    续读
                                  </button>
                                </>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Developer Checkpoints — hidden unless Developer Mode enabled in Settings */}
              {prefs.developerMode && (
                <section className="title-sheet-dev-section">
                  <div className="title-section-head">
                    <h3 className="title-section-heading" style={{ fontSize: 15 }}>
                      场景调试入口
                    </h3>
                    <span className="title-section-note">开发者模式</span>
                  </div>
                  <div className="checkpoint-list" style={{ marginTop: 10 }}>
                    {[
                      { id: 'S01_GATE' as const, title: '永定门外', tag: 'S01', desc: '入城排队与首次判定' },
                      { id: 'S02_PIANPIAN' as const, title: '偏院门边', tag: 'S02', desc: '当面交谈、立绘与画卷' },
                      { id: 'S03_WALL' as const, title: '偏院外廊', tag: 'S03', desc: '隔门闻声边界' },
                      { id: 'S03_UNKNOWN_VOICE' as const, title: '未知声源', tag: 'S03', desc: '未辨身份保护' }
                    ].map((cp) => (
                      <button
                        key={cp.id}
                        type="button"
                        className="checkpoint-item"
                        disabled={busy}
                        onClick={() => {
                          setSavesOpen(false);
                          void startNewCampaign({ opening_mode: 'skip_intro', dev_checkpoint_id: cp.id });
                        }}
                      >
                        <div className="checkpoint-item-top">
                          <span className="checkpoint-item-title">{cp.title}</span>
                          <span className="checkpoint-tag-pill tabular">{cp.tag}</span>
                        </div>
                        <p className="checkpoint-item-desc">{cp.desc}</p>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </div>
          </div>,
          document.body
        )}
    </div>
  );
}
