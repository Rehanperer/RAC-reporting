import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  X,
  Send,
  RotateCcw,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Mic,
  Globe,
  Wand2,
  Award,
  Megaphone,
  ClipboardList,
  FileText,
} from 'lucide-react';
import {
  WRITING_STYLES,
  buildWorkspaceSnapshot,
  type AiChatHistoryMessage,
  type AiMultitaskSnapshot,
  type WritingStyleId,
} from '../../../../shared/aiTypes';
import type {
  ClubDirectory,
  CollaboratorPresence,
  ReportData,
  TemplateMetadata,
} from '../../../../shared/types';
import { sendAiChatMessage } from '../../api/client';
import {
  executeAiAction,
  type AiActionContext,
  type ExecutedAiAction,
} from './aiActionExecutor';

interface UiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  actions?: ExecutedAiAction[];
  undoSnapshot?: ReportData;
  undone?: boolean;
  error?: boolean;
  model?: string;
}

interface AiAssistantDrawerProps {
  open: boolean;
  isMobileTab?: boolean;
  embedded?: boolean;
  hideHeader?: boolean;
  headerExtra?: React.ReactNode;
  queuedPrompt?: string | null;
  onQueuedPromptConsumed?: () => void;
  onClose: () => void;
  activeReport: ReportData;
  reports: ReportData[];
  metadata: TemplateMetadata | null;
  directory: ClubDirectory;
  activeSection: string;
  appMode: 'data' | 'design';
  focusMode: boolean;
  memberName?: string;
  multitasking?: AiMultitaskSnapshot;
  collaborators?: CollaboratorPresence[];
  actionContext: AiActionContext;
  onRestoreUndoSnapshot: (snap: ReportData) => void;
  onBeforeAiMutation?: (preSnapshot: ReportData, summary: string) => void;
  onSessionExpired: () => void;
}

const QUICK_PROMPTS: Array<{
  id: string;
  label: string;
  sub: string;
  icon: React.ReactNode;
  prompt: string;
}> = [
  {
    id: 'interview',
    label: 'Guided Report Interview',
    sub: 'Answer a few quick questions — I will write & fill the whole report',
    icon: <Mic size={14} />,
    prompt:
      'Start a Guided Report Interview for my current project! Ask me my preferred writing style and 2–3 short questions at a time to gather everything you need, then write and fill all narrative sections, objectives, SDGs, outcomes, and the Annual Report Summary professionally.',
  },
  {
    id: 'sdgs',
    label: 'Auto-Pick SDGs & Rotary Focus',
    sub: 'Map exact official SDG sub-goals & Rotary Focus Areas in Section 02',
    icon: <Globe size={14} />,
    prompt:
      'Analyze my current project report and automatically select the most accurate UN Sustainable Development Goal sub-goals (exact official template strings) and 1–3 Rotary Focus Areas directly in Section 02. Explain briefly why each one fits.',
  },
  {
    id: 'polish',
    label: 'Polish & Enrich All Writing',
    sub: 'Upgrade all narrative boxes with rich formatting & professional prose',
    icon: <Wand2 size={14} />,
    prompt:
      'Review and rewrite all my filled narrative sections (Description, Focus Areas, Goals & Takeaways, SMART Objectives & How Met, Project Planning, Outcomes, Scope for Improvement) in my selected writing style—making them descriptive, District 3220 citation-ready, and richly formatted with bold highlights and structured lists. Update them directly in the report.',
  },
  {
    id: 'summary',
    label: 'Write Annual Report Summary',
    sub: 'Craft a tight AGM / District Citation summary paragraph',
    icon: <FileText size={14} />,
    prompt:
      'Write a polished, publication-ready 90–120 word Annual Report Summary paragraph based on my full project report (capturing impact, participation, volunteer hours, and community value) and save it directly into the Annual Report Summary section.',
  },
  {
    id: 'citation',
    label: 'District 3220 Readiness Audit',
    sub: 'Score report quality, catch gaps & auto-fix issues',
    icon: <Award size={14} />,
    prompt:
      'Run a thorough Rotaract District 3220 Citation Readiness review of my active report. Check mandatory fields, quantitative evidence, SMART objective pairing, financial completeness, PR coverage, and scope depth. Give me a score out of 100 and specific improvements you can apply right now.',
  },
  {
    id: 'pr',
    label: 'PR Captions & Thank-You Email',
    sub: 'Generate Instagram/LinkedIn posts + sponsor appreciation email',
    icon: <Megaphone size={14} />,
    prompt:
      'Based on my current project report, write: (1) an engaging Instagram recap caption with hashtags, (2) a professional LinkedIn post for sponsors & partners, and (3) a warm Sponsor/Partner Thank-You email template ready to copy and send.',
  },
  {
    id: 'notes',
    label: 'Turn Raw Notes into Report',
    sub: 'Paste messy WhatsApp/meeting notes to auto-fill tables & text',
    icon: <ClipboardList size={14} />,
    prompt:
      'I want to paste raw WhatsApp/meeting notes (names, hours, attendance, finances, event details) so you can extract everything cleanly into the right sections and write the descriptions. Ask me to paste my notes now!',
  },
];

/**
 * Clean, lightweight Markdown renderer with 1-click Copy buttons on fenced blocks (captions/emails).
 */
const MarkdownReply: React.FC<{ content: string }> = ({ content }) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyBlock = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1800);
    });
  };

  const renderInline = (line: string, keyPrefix: string): React.ReactNode[] => {
    const out: React.ReactNode[] = [];
    const re = /(\*\*([^*]+)\*\*|`([^`]+)`|\*([^*\n]+)\*)/g;
    let last = 0;
    let m: RegExpExecArray | null;
    let idx = 0;
    while ((m = re.exec(line)) !== null) {
      if (m.index > last) out.push(line.slice(last, m.index));
      if (m[2]) out.push(<strong key={`${keyPrefix}-b-${idx++}`}>{m[2]}</strong>);
      else if (m[3]) out.push(<code key={`${keyPrefix}-c-${idx++}`}>{m[3]}</code>);
      else if (m[4]) out.push(<em key={`${keyPrefix}-i-${idx++}`}>{m[4]}</em>);
      last = re.lastIndex;
    }
    if (last < line.length) out.push(line.slice(last));
    return out;
  };

  // Split out fenced code blocks (```...```) so captions/emails get a 1-click Copy button
  const segments = content.split(/```(?:[a-zA-Z]*)\n?([\s\S]*?)```/g);

  return (
    <div className="ai-md">
      {segments.map((seg, sIdx) => {
        if (sIdx % 2 === 1) {
          const trimmed = seg.trim();
          const bKey = `blk-${sIdx}`;
          return (
            <div key={bKey} className="ai-copy-box">
              <button
                type="button"
                className="ai-copy-btn"
                onClick={() => copyBlock(bKey, trimmed)}
                title="Copy text"
              >
                {copiedKey === bKey ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedKey === bKey ? 'Copied' : 'Copy'}</span>
              </button>
              <pre>{trimmed}</pre>
            </div>
          );
        }

        const lines = seg.split('\n');
        const nodes: React.ReactNode[] = [];
        let listItems: { kind: 'ul' | 'ol'; items: React.ReactNode[] } | null = null;

        const flushList = (keyIdx: number) => {
          if (!listItems) return;
          if (listItems.kind === 'ul') {
            nodes.push(<ul key={`ul-${sIdx}-${keyIdx}`}>{listItems.items}</ul>);
          } else {
            nodes.push(<ol key={`ol-${sIdx}-${keyIdx}`}>{listItems.items}</ol>);
          }
          listItems = null;
        };

        lines.forEach((rawLine, lIdx) => {
          const line = rawLine.trim();
          if (!line) {
            flushList(lIdx);
            return;
          }
          const hMatch = line.match(/^#{1,4}\s+(.+)$/);
          if (hMatch) {
            flushList(lIdx);
            nodes.push(
              <div key={`h-${sIdx}-${lIdx}`} className="ai-md-heading">
                {renderInline(hMatch[1], `${sIdx}-${lIdx}`)}
              </div>
            );
            return;
          }
          const ulMatch = line.match(/^[-•*]\s+(.+)$/);
          if (ulMatch) {
            if (!listItems || listItems.kind !== 'ul') {
              flushList(lIdx);
              listItems = { kind: 'ul', items: [] };
            }
            listItems.items.push(
              <li key={`li-${sIdx}-${lIdx}`}>{renderInline(ulMatch[1], `${sIdx}-${lIdx}`)}</li>
            );
            return;
          }
          const olMatch = line.match(/^\d+[.)]\s+(.+)$/);
          if (olMatch) {
            if (!listItems || listItems.kind !== 'ol') {
              flushList(lIdx);
              listItems = { kind: 'ol', items: [] };
            }
            listItems.items.push(
              <li key={`li-${sIdx}-${lIdx}`}>{renderInline(olMatch[1], `${sIdx}-${lIdx}`)}</li>
            );
            return;
          }
          flushList(lIdx);
          nodes.push(
            <p key={`p-${sIdx}-${lIdx}`}>{renderInline(line, `${sIdx}-${lIdx}`)}</p>
          );
        });
        flushList(lines.length);

        return <React.Fragment key={`seg-${sIdx}`}>{nodes}</React.Fragment>;
      })}
    </div>
  );
};

export const AiAssistantDrawer: React.FC<AiAssistantDrawerProps> = ({
  open,
  isMobileTab = false,
  embedded = false,
  hideHeader = false,
  headerExtra,
  queuedPrompt,
  onQueuedPromptConsumed,
  onClose,
  activeReport,
  reports,
  metadata,
  directory,
  activeSection,
  appMode,
  focusMode,
  memberName,
  multitasking,
  collaborators,
  actionContext,
  onRestoreUndoSnapshot,
  onBeforeAiMutation,
  onSessionExpired,
}) => {
  const [writingStyle, setWritingStyle] = useState<WritingStyleId>('district_citation');
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [apiHistory, setApiHistory] = useState<AiChatHistoryMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open && !isMobileTab && !embedded) {
      window.setTimeout(() => inputRef.current?.focus(), 80);
    }
  }, [open, isMobileTab, embedded]);

  useEffect(() => {
    if (open && queuedPrompt) {
      setInput(queuedPrompt);
      onQueuedPromptConsumed?.();
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [open, queuedPrompt, onQueuedPromptConsumed]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, busy]);

  if (!open) return null;

  const makeSnapshot = () =>
    buildWorkspaceSnapshot({
      activeReport,
      reports,
      metadata,
      activeSection,
      appMode,
      focusMode,
      memberName,
      directoryMembers: directory.members.map((m) => (m.defaultRole ? `${m.name} (${m.defaultRole})` : m.name)),
      directoryClubs: directory.rotaractClubs,
      directoryPartners: directory.partners.map((p) => `${p.name} [${p.kind}]`),
      multitasking,
      collaborators,
    });

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || busy) return;

    const userMsg: UiMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
    };

    const nextUi = [...messages, userMsg];
    const nextHistory: AiChatHistoryMessage[] = [...apiHistory, { role: 'user', content: text }];

    setMessages(nextUi);
    setApiHistory(nextHistory);
    if (!overrideText) setInput('');
    setBusy(true);

    try {
      const snap = makeSnapshot();
      const firstRes = await sendAiChatMessage({
        messages: nextHistory,
        snapshot: snap,
        writingStyle,
        allowTools: true,
      });

      const executedActions: ExecutedAiAction[] = [];
      let undoSnapshot: ReportData | undefined;

      if (firstRes.toolCalls.length > 0) {
        const preEditSnapshot = structuredClone(activeReport);
        let switchedOrCreated = false;
        for (const call of firstRes.toolCalls) {
          const outcome = await executeAiAction(call, actionContext);
          executedActions.push(outcome);
          if (
            outcome.ok &&
            (outcome.tool === 'switch_report' ||
              outcome.tool === 'create_new_report' ||
              outcome.tool === 'duplicate_current_report')
          ) {
            switchedOrCreated = true;
          }
          if (outcome.mutatedReport && !undoSnapshot && !switchedOrCreated) {
            undoSnapshot = preEditSnapshot;
          }
        }
        if (switchedOrCreated) {
          undoSnapshot = undefined;
        } else if (undoSnapshot && onBeforeAiMutation) {
          const mutSummary = executedActions
            .filter((a) => a.mutatedReport)
            .map((a) => a.label)
            .join('; ');
          onBeforeAiMutation(undoSnapshot, mutSummary || 'AI Copilot edits');
        }
      }

      let finalReply = firstRes.reply;
      let updatedHistory = [...nextHistory];

      if (firstRes.toolCalls.length > 0 && firstRes.rawAssistantMessage) {
        const toolResultMsgs: AiChatHistoryMessage[] = executedActions.map((act) => ({
          role: 'tool',
          tool_call_id: act.id,
          name: act.tool,
          content: JSON.stringify({ ok: act.ok, label: act.label, detail: act.detail }),
        }));
        updatedHistory = [...updatedHistory, firstRes.rawAssistantMessage, ...toolResultMsgs];

        // If Groq returned tool calls without an accompanying text summary, request a fast concise summary
        if (!finalReply) {
          const followUp = await sendAiChatMessage({
            messages: updatedHistory,
            snapshot: snap,
            writingStyle,
            allowTools: false,
          });
          finalReply = followUp.reply || 'Done! I updated your workspace as requested.';
          updatedHistory = [...updatedHistory, { role: 'assistant', content: finalReply }];
        } else {
          updatedHistory = [...updatedHistory, { role: 'assistant', content: finalReply }];
        }
      } else {
        updatedHistory = [...updatedHistory, { role: 'assistant', content: finalReply }];
      }

      setApiHistory(updatedHistory);
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: finalReply || 'Done!',
          actions: executedActions.length > 0 ? executedActions : undefined,
          undoSnapshot,
          model: firstRes.model,
        },
      ]);
    } catch (err) {
      const msg = (err as Error).message || 'AI request failed.';
      if (msg === 'SESSION_EXPIRED') {
        onSessionExpired();
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          content: `Sorry, I couldn't complete that right now: ${msg}`,
          error: true,
        },
      ]);
    } finally {
      setBusy(false);
      window.setTimeout(() => inputRef.current?.focus(), 50);
    }
  };

  const handleClearChat = () => {
    setMessages([]);
    setApiHistory([]);
  };

  const activeStyleSpec = WRITING_STYLES.find((s) => s.id === writingStyle) ?? WRITING_STYLES[0];

  return (
    <aside
      className={`ai-drawer${isMobileTab || embedded ? ' mobile-tab-mode' : ''}`}
      role="complementary"
      aria-label="Rotaract AI Copilot"
    >
      {/* Header (omitted when inside a FloatingWindow that provides its own title bar) */}
      {!hideHeader && (
      <div className="ai-drawer-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span className="ai-sparkle-badge">
            <Sparkles size={14} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>Rotaract AI Copilot</span>
              <span className="ai-model-tag">Groq</span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              Active: {activeReport.projectName || activeReport.title || 'Untitled Report'}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {headerExtra}
          {messages.length > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-icon"
              onClick={handleClearChat}
              title="Start fresh conversation"
              disabled={busy}
            >
              <Trash2 size={13.5} />
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-icon"
            onClick={onClose}
            title="Close AI Copilot (Alt + I or Esc)"
          >
            <X size={14} />
          </button>
        </div>
      </div>
      )}

      {/* Writing Style Selector Bar */}
      <div className="ai-style-bar">
        <div className="ai-style-label">
          <span>Writing Style</span>
          <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>{activeStyleSpec.label}</span>
        </div>
        <div className="ai-style-pills">
          {WRITING_STYLES.map((st) => (
            <button
              key={st.id}
              type="button"
              className={`ai-style-pill${writingStyle === st.id ? ' active' : ''}`}
              onClick={() => setWritingStyle(st.id)}
              title={st.description}
            >
              {st.shortLabel}
            </button>
          ))}
        </div>
      </div>

      {/* Chat Stream / Welcome Launcher */}
      <div className="ai-drawer-scroll" ref={scrollRef}>
        {messages.length === 0 ? (
          <div className="ai-welcome">
            <div className="ai-welcome-title">How can I help with this report?</div>
            <p className="ai-welcome-sub">
              I know Rotaract District 3220 reporting standards and can interview you, write rich sections,
              map exact SDGs, bulk-import Excel/CSV tables, control split-screen &amp; floating windows,
              lock sections, save checkpoints, or export directly.
            </p>

            <div className="ai-quick-grid">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  className="ai-quick-card"
                  disabled={busy}
                  onClick={() => void handleSend(q.prompt)}
                >
                  <span className="ai-quick-icon">{q.icon}</span>
                  <div className="ai-quick-text">
                    <strong>{q.label}</strong>
                    <span>{q.sub}</span>
                  </div>
                </button>
              ))}
            </div>

            <div className="ai-try-commands">
              <div className="ai-try-label">Or command the studio directly:</div>
              <div className="ai-try-chips">
                {[
                  'Open Section 04 Finance in split screen',
                  'Switch to Triple AI Studio layout',
                  'Lock Finance as Treasurer',
                  'Save a checkpoint & open Version History',
                  'Open Excel bulk paste for expenses',
                  'Export this report as Word',
                ].map((cmd) => (
                  <button
                    key={cmd}
                    type="button"
                    className="dir-chip"
                    onClick={() => setInput(cmd)}
                  >
                    “{cmd}”
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="ai-msg-list">
            {messages.map((m) => (
              <div key={m.id} className={`ai-msg ${m.role}${m.error ? ' error' : ''}`}>
                {m.actions && m.actions.length > 0 && (
                  <div className="ai-actions-wrap">
                    {m.actions.map((act) => (
                      <div key={act.id} className={`ai-action-chip${act.ok ? ' ok' : ' fail'}`}>
                        {act.ok ? <CheckCircle2 size={12.5} /> : <AlertTriangle size={12.5} />}
                        <span>
                          <strong>{act.label}</strong>
                          {act.detail ? ` — ${act.detail}` : ''}
                        </span>
                      </div>
                    ))}
                    {m.undoSnapshot && !m.undone && (
                      <button
                        type="button"
                        className="ai-undo-btn"
                        onClick={() => {
                          onRestoreUndoSnapshot(m.undoSnapshot!);
                          setMessages((prev) =>
                            prev.map((x) => (x.id === m.id ? { ...x, undone: true } : x))
                          );
                        }}
                      >
                        <RotateCcw size={11.5} /> Undo AI report edit
                      </button>
                    )}
                    {m.undone && <span className="ai-undone-note">Reverted to previous version</span>}
                  </div>
                )}

                {m.role === 'user' ? (
                  <div className="ai-user-bubble">{m.content}</div>
                ) : (
                  <div className="ai-assistant-bubble">
                    <MarkdownReply content={m.content} />
                  </div>
                )}
              </div>
            ))}

            {busy && (
              <div className="ai-msg assistant">
                <div className="ai-thinking">
                  <span className="ai-dot" />
                  <span className="ai-dot" />
                  <span className="ai-dot" />
                  <span>Thinking &amp; crafting…</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Quick Compact Pill Strip when chat is already active */}
      {messages.length > 0 && (
        <div className="ai-mini-chips">
          <button
            type="button"
            className="dir-chip"
            disabled={busy}
            onClick={() => void handleSend(QUICK_PROMPTS[0].prompt)}
          >
            🎙️ Interview
          </button>
          <button
            type="button"
            className="dir-chip"
            disabled={busy}
            onClick={() => void handleSend(QUICK_PROMPTS[1].prompt)}
          >
            🌍 Auto SDGs
          </button>
          <button
            type="button"
            className="dir-chip"
            disabled={busy}
            onClick={() => void handleSend(QUICK_PROMPTS[2].prompt)}
          >
            ✨ Polish All
          </button>
          <button
            type="button"
            className="dir-chip"
            disabled={busy}
            onClick={() => void handleSend('Export this report as a Word .docx file now.')}
          >
            🚀 Export DOCX
          </button>
        </div>
      )}

      {/* Composer */}
      <div className="ai-composer">
        <textarea
          ref={inputRef}
          className="ai-input"
          rows={2}
          disabled={busy}
          value={input}
          placeholder="Ask me to interview you, write sections, paste raw notes, switch projects, or export..."
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void handleSend();
            }
          }}
        />
        <button
          type="button"
          className="btn btn-primary ai-send-btn"
          disabled={busy || !input.trim()}
          onClick={() => void handleSend()}
          title="Send message (Enter)"
        >
          <Send size={14} />
        </button>
      </div>
    </aside>
  );
};
