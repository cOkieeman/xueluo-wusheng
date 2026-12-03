import { useEffect, useMemo, useRef, useState } from 'react';
import { getCachedAsset } from '../contracts/assetManifest';
import {
  IconBookOpen,
  IconCheck,
  IconClose,
  IconEdit,
  IconKey,
  IconSeal,
  IconTrash
} from '../design/icons';
import { usePreserveScroll } from '../platform/usePreserveScroll';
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
 * 卷首 — Clean consumer game entry screen.
 * Keeps the player doorway serene and focused; developer checkpoints stay hidden
 * unless Developer Mode is explicitly enabled in Settings.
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
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const { recordScroll } = usePreserveScroll(scrollRef, active);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Focus inline rename input without triggering scroll-jump
  useEffect(() => {
    if (renamingId) {
      renameInputRef.current?.focus({ preventScroll: true });
      renameInputRef.current?.select();
    }
  }, [renamingId]);

  const heroArt = getCachedAsset(manifest, 'cg_01');
  const needsModelSetup =
    session.engineKind === 'real_local_engine' && modelConfig && !modelConfig.has_api_key;

  const visibleCampaigns = useMemo(() => {
    const filtered = prefs.developerMode
      ? campaigns
      : campaigns.filter((c) => !/^(开发检查点|S0\d)/.test(c.title));
    return [...filtered].sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  }, [campaigns, prefs.developerMode]);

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
    }
  };

  return (
    <div ref={scrollRef} className="title-screen mac-scroll" onScroll={recordScroll}>
      <section className="title-hero">
        <div className="title-hero-rings" />

        <div className="title-hero-copy">
          <div className="title-seal-row">
            <IconSeal size={15} />
            <span>顺治六年 · 早春北京</span>
          </div>

          <h1 className="title-main-heading">雪落无声</h1>

          <p className="title-lead">永定门外暮寒，一卷旧稿，四年别离。</p>

          <div className="title-cta-group">
            {snapshot ? (
              <button
                type="button"
                className="btn btn-brass"
                style={{ minHeight: 42, padding: '0 22px' }}
                disabled={busy}
                onClick={() => setSection('play')}
              >
                <IconBookOpen size={16} />
                <span>继续游玩</span>
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-brass"
                style={{ minHeight: 42, padding: '0 22px' }}
                disabled={busy}
                onClick={() => void startNewCampaign({ opening_mode: 'read_intro' })}
              >
                <IconBookOpen size={16} />
                <span>开始新局</span>
              </button>
            )}

            {snapshot && (
              <button
                type="button"
                className="title-btn-dark-ghost"
                disabled={busy}
                onClick={() => void startNewCampaign({ opening_mode: 'read_intro' })}
              >
                开始新局
              </button>
            )}

            <button
              type="button"
              className="title-btn-dark-ghost"
              disabled={busy}
              onClick={() =>
                void startNewCampaign({ opening_mode: 'skip_intro', dev_checkpoint_id: 'S01_GATE' })
              }
            >
              跳过导语
            </button>
          </div>

          {needsModelSetup && (
            <button
              type="button"
              className="btn btn-subtle"
              style={{
                alignSelf: 'flex-start',
                color: 'var(--stage-brass)',
                paddingLeft: 0,
                fontSize: 13
              }}
              onClick={() => setSection('settings')}
            >
              <IconKey size={14} />
              <span>尚未配置模型 · 前往填写 API</span>
            </button>
          )}
        </div>

        <div className="title-artwork-frame">
          <span className="hui-corner hui-corner-tl" />
          <span className="hui-corner hui-corner-tr" />
          <span className="hui-corner hui-corner-bl" />
          <span className="hui-corner hui-corner-br" />
          <div className="title-artwork-inner">
            {heroArt && <img src={heroArt.url} alt="" className="title-artwork-img" />}
          </div>
        </div>
      </section>

      <div className="title-body">
        {/* Saved Games */}
        <section>
          <div className="title-section-head">
            <h2 className="title-section-heading">我的存档</h2>
            {visibleCampaigns.length > 0 && (
              <span className="title-section-note tabular">{visibleCampaigns.length} 份</span>
            )}
          </div>

          {visibleCampaigns.length === 0 ? (
            <div className="mac-group" style={{ marginTop: 14 }}>
              <div className="mac-row">
                <div className="mac-row-info">
                  <span className="mac-row-label">暂无进度</span>
                  <span className="mac-row-desc">点击上方「开始新局」，步入早春的永定门。</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="mac-group" style={{ marginTop: 14 }}>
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
                                onClick={() => void loadCampaign(camp.campaign_id, true)}
                              >
                                继续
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
        </section>

        {/* Developer Checkpoints — hidden by default in consumer UI */}
        {prefs.developerMode && (
          <section>
            <div className="title-section-head">
              <h2 className="title-section-heading">场景调试入口</h2>
              <span className="title-section-note">开发者模式</span>
            </div>

            <div className="checkpoint-list" style={{ marginTop: 14 }}>
              <button
                type="button"
                className="checkpoint-item"
                disabled={busy}
                onClick={() =>
                  void startNewCampaign({
                    opening_mode: 'skip_intro',
                    dev_checkpoint_id: 'S01_GATE'
                  })
                }
              >
                <div className="checkpoint-item-top">
                  <span className="checkpoint-item-title">永定门外</span>
                  <span className="checkpoint-tag-pill tabular">S01</span>
                </div>
                <p className="checkpoint-item-desc">入城排队与首次判定</p>
              </button>

              <button
                type="button"
                className="checkpoint-item"
                disabled={busy}
                onClick={() =>
                  void startNewCampaign({
                    opening_mode: 'skip_intro',
                    dev_checkpoint_id: 'S02_PIANPIAN'
                  })
                }
              >
                <div className="checkpoint-item-top">
                  <span className="checkpoint-item-title">偏院门边</span>
                  <span className="checkpoint-tag-pill tabular">S02</span>
                </div>
                <p className="checkpoint-item-desc">当面交谈、立绘与画卷</p>
              </button>

              <button
                type="button"
                className="checkpoint-item"
                disabled={busy}
                onClick={() =>
                  void startNewCampaign({
                    opening_mode: 'skip_intro',
                    dev_checkpoint_id: 'S03_WALL'
                  })
                }
              >
                <div className="checkpoint-item-top">
                  <span className="checkpoint-item-title">偏院外廊</span>
                  <span className="checkpoint-tag-pill tabular">S03</span>
                </div>
                <p className="checkpoint-item-desc">隔门闻声边界</p>
              </button>

              <button
                type="button"
                className="checkpoint-item"
                disabled={busy}
                onClick={() =>
                  void startNewCampaign({
                    opening_mode: 'skip_intro',
                    dev_checkpoint_id: 'S03_UNKNOWN_VOICE'
                  })
                }
              >
                <div className="checkpoint-item-top">
                  <span className="checkpoint-item-title">未知声源</span>
                  <span className="checkpoint-tag-pill tabular">S03</span>
                </div>
                <p className="checkpoint-item-desc">未辨身份保护</p>
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
