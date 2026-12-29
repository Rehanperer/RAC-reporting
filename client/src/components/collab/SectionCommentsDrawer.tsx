import React, { useMemo, useState } from 'react';
import {
  AtSign,
  CheckCircle2,
  MessageSquare,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ClubDirectory,
  CollaboratorPresence,
  LockableSectionKey,
  ReportCommentThread,
} from '../../../../shared/types';
import { LOCKABLE_SECTION_LABELS } from '../../../../shared/collab';
import { colorForCollaborator } from './LiveCursorsOverlay';

interface SectionCommentsDrawerProps {
  open: boolean;
  onClose: () => void;
  activeSection: LockableSectionKey;
  comments: ReportCommentThread[];
  directory: ClubDirectory;
  collaborators: CollaboratorPresence[];
  actorName: string;
  onCreateComment: (params: {
    sectionKey: LockableSectionKey;
    fieldLabel: string;
    body: string;
  }) => Promise<void>;
  onReplyComment: (comment: ReportCommentThread, body: string) => Promise<void>;
  onResolveComment: (comment: ReportCommentThread, resolved: boolean) => Promise<void>;
  onDeleteComment: (commentId: string) => Promise<void>;
  onJumpToSection: (sectionKey: LockableSectionKey) => void;
}

const SECTION_FIELD_SUGGESTIONS: Record<LockableSectionKey, string[]> = {
  cover: ['Cover Page', 'Project Name', 'Currency'],
  sec01: ['Project Type', 'Participating Clubs', 'Project Date', 'Venue', 'Avenue'],
  sec02: ['Project Description', 'Focus Areas', 'Objectives', 'SDGs (1–17)', 'Rotary Focus Areas'],
  sec03: ['Project Chairs', 'Project Committee', 'Rotaract Attendance', 'DSC & Other Attendance'],
  sec04: ['Incomes', 'Expenses', 'Receipts & Balance'],
  sec05: ['Project Planning', 'PR Plan Timeline', 'PR Links'],
  sec06: ['Beneficiaries', 'Partners'],
  sec07: ['Short-Term Outcomes', 'Long-Term Outcomes', 'Scope for Improvement'],
  sec08: ['Photographs', 'Captions', 'Photo Layout'],
  summary: ['Annual Report Summary'],
  design: ['Design Layout', 'Logos & Styling'],
};

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function renderBodyWithMentions(text: string): React.ReactNode {
  const parts = text.split(/(@[A-Za-z][A-Za-z0-9._-]*(?:\s[A-Za-z][A-Za-z0-9._-]*)?)/g);
  return parts.map((part, idx) =>
    part.startsWith('@') ? (
      <span key={idx} className="comment-mention-chip">
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const SectionCommentsDrawer: React.FC<SectionCommentsDrawerProps> = ({
  open,
  onClose,
  activeSection,
  comments,
  directory,
  collaborators,
  actorName,
  onCreateComment,
  onReplyComment,
  onResolveComment,
  onDeleteComment,
  onJumpToSection,
}) => {
  const [scopeTab, setScopeTab] = useState<'section' | 'all'>('section');
  const [statusTab, setStatusTab] = useState<'open' | 'resolved'>('open');
  const [fieldLabel, setFieldLabel] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);

  const mentionCandidates = useMemo(() => {
    const names = new Set<string>();
    for (const c of collaborators) {
      if (c.memberName && c.memberName !== actorName) names.add(c.memberName);
    }
    for (const m of directory.members ?? []) {
      if (m.name?.trim()) names.add(m.name.trim());
    }
    return Array.from(names).slice(0, 12);
  }, [collaborators, directory.members, actorName]);

  // Detect live `@query` at end of composer for quick 1-click @mention autocomplete
  const mentionQuery = useMemo(() => {
    const m = draftBody.match(/(?:^|\s)@([A-Za-z0-9._-]{0,24})$/);
    return m ? m[1].toLowerCase() : null;
  }, [draftBody]);

  const matchingMentions = useMemo(() => {
    if (mentionQuery === null) return [];
    return mentionCandidates
      .filter((name) => name.toLowerCase().includes(mentionQuery))
      .slice(0, 5);
  }, [mentionCandidates, mentionQuery]);

  const openCountTotal = useMemo(
    () => comments.filter((c) => !c.resolved).length,
    [comments]
  );
  const openCountSection = useMemo(
    () => comments.filter((c) => !c.resolved && c.sectionKey === activeSection).length,
    [comments, activeSection]
  );

  const visibleThreads = useMemo(() => {
    return comments.filter((c) => {
      if (scopeTab === 'section' && c.sectionKey !== activeSection) return false;
      if (statusTab === 'open' && c.resolved) return false;
      if (statusTab === 'resolved' && !c.resolved) return false;
      return true;
    });
  }, [comments, scopeTab, statusTab, activeSection]);

  if (!open) return null;

  const fieldOptions = SECTION_FIELD_SUGGESTIONS[activeSection] ?? [];

  const insertMention = (name: string) => {
    const next = draftBody.replace(/(?:^|\s)@[A-Za-z0-9._-]{0,24}$/, (match) => {
      const lead = match.startsWith(' ') ? ' ' : '';
      return `${lead}@${name} `;
    });
    setDraftBody(next);
  };

  const handleSubmitNew = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draftBody.trim();
    if (!text || submitting) return;
    setSubmitting(true);
    try {
      await onCreateComment({
        sectionKey: activeSection,
        fieldLabel: fieldLabel || fieldOptions[0] || LOCKABLE_SECTION_LABELS[activeSection] || activeSection,
        body: text,
      });
      setDraftBody('');
      setStatusTab('open');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitReply = async (thread: ReportCommentThread) => {
    const text = (replyDrafts[thread.id] || '').trim();
    if (!text) return;
    setReplyDrafts((prev) => ({ ...prev, [thread.id]: '' }));
    await onReplyComment(thread, text);
  };

  return (
    <div className="comments-drawer" role="dialog" aria-label="Review Comments">
      <div className="comments-drawer-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <MessageSquare size={15} style={{ color: 'var(--accent)' }} />
          <div>
            <div style={{ fontWeight: 700, fontSize: 13.5 }}>Review Comments</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {openCountTotal} open across report · @mention teammates
            </div>
          </div>
        </div>
        <button type="button" className="btn btn-sm btn-icon" onClick={onClose} aria-label="Close comments">
          <X size={14} />
        </button>
      </div>

      {/* Scope & Status Filters */}
      <div className="comments-filter-bar">
        <div className="segmented">
          <button
            type="button"
            className={scopeTab === 'section' ? 'active' : ''}
            onClick={() => setScopeTab('section')}
          >
            This Section ({openCountSection})
          </button>
          <button
            type="button"
            className={scopeTab === 'all' ? 'active' : ''}
            onClick={() => setScopeTab('all')}
          >
            All ({openCountTotal})
          </button>
        </div>
        <div className="segmented">
          <button
            type="button"
            className={statusTab === 'open' ? 'active' : ''}
            onClick={() => setStatusTab('open')}
          >
            Open
          </button>
          <button
            type="button"
            className={statusTab === 'resolved' ? 'active' : ''}
            onClick={() => setStatusTab('resolved')}
          >
            Resolved
          </button>
        </div>
      </div>

      {/* Composer */}
      <form className="comments-composer" onSubmit={(e) => void handleSubmitNew(e)}>
        <div className="comments-field-row">
          <select
            className="select comments-field-select"
            value={fieldLabel}
            onChange={(e) => setFieldLabel(e.target.value)}
            aria-label="Target field"
          >
            <option value="">
              Pin to: {LOCKABLE_SECTION_LABELS[activeSection] || activeSection}
            </option>
            {fieldOptions.map((f) => (
              <option key={f} value={f}>
                Pin to: {f}
              </option>
            ))}
          </select>
          {mentionCandidates.length > 0 && (
            <button
              type="button"
              className="btn btn-sm"
              title="Insert @mention"
              onClick={() => setDraftBody((b) => (b.endsWith(' ') || !b ? `${b}@` : `${b} @`))}
            >
              <AtSign size={12.5} />
            </button>
          )}
        </div>

        <div style={{ position: 'relative' }}>
          <textarea
            className="textarea comments-textarea"
            rows={2}
            placeholder="Leave a review note... type @ to mention a club member"
            value={draftBody}
            onChange={(e) => setDraftBody(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleSubmitNew(e);
              }
            }}
          />
          {matchingMentions.length > 0 && (
            <div className="comments-mention-menu">
              {matchingMentions.map((name) => (
                <button
                  key={name}
                  type="button"
                  className="comments-mention-opt"
                  onClick={() => insertMention(name)}
                >
                  <span
                    className="comments-mini-avatar"
                    style={{ background: colorForCollaborator(name) }}
                  >
                    {name.slice(0, 1).toUpperCase()}
                  </span>
                  <span>{name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>⌘/Ctrl + Enter to post</span>
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={!draftBody.trim() || submitting}
          >
            <Send size={12} />
            <span>{submitting ? 'Posting...' : 'Post Note'}</span>
          </button>
        </div>
      </form>

      {/* Thread List */}
      <div className="comments-thread-list">
        {visibleThreads.length === 0 ? (
          <div className="comments-empty">
            <MessageSquare size={22} style={{ opacity: 0.45 }} />
            <div>
              {statusTab === 'open'
                ? scopeTab === 'section'
                  ? 'No open review comments in this section.'
                  : 'All caught up — no open comments on this report!'
                : 'No resolved comments yet.'}
            </div>
          </div>
        ) : (
          visibleThreads.map((thread) => (
            <div key={thread.id} className={`comment-card${thread.resolved ? ' resolved' : ''}`}>
              <div className="comment-card-top">
                <span
                  className="comments-mini-avatar"
                  style={{ background: colorForCollaborator(thread.authorName) }}
                >
                  {thread.authorName.slice(0, 1).toUpperCase()}
                </span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700 }}>{thread.authorName}</div>
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', gap: 5, alignItems: 'center' }}>
                    <button
                      type="button"
                      className="comment-pin-link"
                      onClick={() => onJumpToSection(thread.sectionKey)}
                      title="Jump to section"
                    >
                      {thread.fieldLabel || LOCKABLE_SECTION_LABELS[thread.sectionKey] || thread.sectionKey}
                    </button>
                    <span>·</span>
                    <span>{formatRelativeTime(thread.createdAt)}</span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 3 }}>
                  <button
                    type="button"
                    className="pane-icon-btn"
                    title={thread.resolved ? 'Reopen thread' : 'Mark resolved'}
                    onClick={() => void onResolveComment(thread, !thread.resolved)}
                  >
                    {thread.resolved ? (
                      <RotateCcw size={12.5} style={{ color: 'var(--warning)' }} />
                    ) : (
                      <CheckCircle2 size={13} style={{ color: 'var(--success)' }} />
                    )}
                  </button>
                  <button
                    type="button"
                    className="pane-icon-btn"
                    title="Delete thread"
                    onClick={() => void onDeleteComment(thread.id)}
                  >
                    <Trash2 size={12.5} />
                  </button>
                </div>
              </div>

              <div className="comment-card-body">{renderBodyWithMentions(thread.body)}</div>

              {thread.resolved && thread.resolvedBy && (
                <div className="comment-resolved-note">
                  <CheckCircle2 size={11.5} />
                  <span>Resolved by {thread.resolvedBy}</span>
                </div>
              )}

              {/* Replies */}
              {thread.replies.length > 0 && (
                <div className="comment-replies">
                  {thread.replies.map((r) => (
                    <div key={r.id} className="comment-reply-row">
                      <div style={{ fontSize: 11.5, fontWeight: 700, display: 'flex', justifyContent: 'space-between' }}>
                        <span>{r.authorName}</span>
                        <span style={{ fontWeight: 400, fontSize: 10, color: 'var(--text-muted)' }}>
                          {formatRelativeTime(r.createdAt)}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, lineHeight: 1.45, marginTop: 2 }}>
                        {renderBodyWithMentions(r.body)}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Quick Reply */}
              {!thread.resolved && (
                <div className="comment-reply-footer">
                  {replyOpenId === thread.id ? (
                    <div style={{ display: 'flex', gap: 5, width: '100%' }}>
                      <input
                        type="text"
                        className="input"
                        style={{ height: 30, fontSize: 12, flex: 1 }}
                        placeholder="Write a reply..."
                        value={replyDrafts[thread.id] || ''}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({ ...prev, [thread.id]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleSubmitReply(thread);
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={!(replyDrafts[thread.id] || '').trim()}
                        onClick={() => void handleSubmitReply(thread)}
                      >
                        <Send size={11.5} />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="comment-reply-trigger"
                      onClick={() => setReplyOpenId(thread.id)}
                    >
                      Reply ({thread.replies.length})
                    </button>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
