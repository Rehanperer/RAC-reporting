import React, { useEffect, useState } from 'react';
import {
  Plus,
  Trash2,
  Copy,
  Check,
  Sparkles,
  StickyNote,
} from 'lucide-react';

interface ScratchNote {
  id: string;
  title: string;
  content: string;
  updatedAt: number;
}

const STORAGE_KEY = 'rac_scratchpad_notes_v1';

function loadNotes(): ScratchNote[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const arr = JSON.parse(raw) as ScratchNote[];
      if (Array.isArray(arr) && arr.length > 0) return arr;
    }
  } catch {
    // ignore storage errors
  }
  return [
    {
      id: 'note_1',
      title: 'Meeting & WhatsApp Notes',
      content: '',
      updatedAt: Date.now(),
    },
  ];
}

interface ScratchpadPanelProps {
  onSendToAi?: (noteText: string) => void;
  onNotify?: (msg: string) => void;
}

export const ScratchpadPanel: React.FC<ScratchpadPanelProps> = ({ onSendToAi, onNotify }) => {
  const [notes, setNotes] = useState<ScratchNote[]>(loadNotes);
  const [activeId, setActiveId] = useState<string>(() => loadNotes()[0]?.id || 'note_1');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
    } catch {
      // ignore quota errors
    }
  }, [notes]);

  const activeNote = notes.find((n) => n.id === activeId) ?? notes[0];
  const wordCount = activeNote?.content.trim() ? activeNote.content.trim().split(/\s+/).length : 0;

  const addNote = () => {
    const next: ScratchNote = {
      id: `note_${Date.now().toString(36)}`,
      title: `Note ${notes.length + 1}`,
      content: '',
      updatedAt: Date.now(),
    };
    setNotes((prev) => [...prev, next]);
    setActiveId(next.id);
  };

  const deleteNote = (id: string) => {
    if (notes.length <= 1) {
      setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, content: '' } : n)));
      return;
    }
    const remaining = notes.filter((n) => n.id !== id);
    setNotes(remaining);
    if (activeId === id) setActiveId(remaining[0].id);
  };

  const updateActive = (patch: Partial<ScratchNote>) => {
    if (!activeNote) return;
    setNotes((prev) =>
      prev.map((n) => (n.id === activeNote.id ? { ...n, ...patch, updatedAt: Date.now() } : n))
    );
  };

  const handleCopy = () => {
    if (!activeNote?.content.trim()) return;
    void navigator.clipboard?.writeText(activeNote.content).then(() => {
      setCopied(true);
      onNotify?.('Copied scratchpad notes.');
      window.setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <div className="scratchpad-root">
      <div className="scratchpad-tabs">
        {notes.map((n) => (
          <div
            key={n.id}
            className={`scratchpad-tab${n.id === activeNote?.id ? ' active' : ''}`}
            onClick={() => setActiveId(n.id)}
          >
            <StickyNote size={11.5} style={{ flexShrink: 0, opacity: 0.7 }} />
            <span className="scratchpad-tab-name">{n.title || 'Untitled'}</span>
            {notes.length > 1 && (
              <button
                type="button"
                className="scratchpad-tab-x"
                onClick={(e) => {
                  e.stopPropagation();
                  deleteNote(n.id);
                }}
                title="Delete note"
              >
                <Trash2 size={10.5} />
              </button>
            )}
          </div>
        ))}
        <button type="button" className="scratchpad-add-btn" onClick={addNote} title="New note tab">
          <Plus size={13} />
        </button>
      </div>

      {activeNote && (
        <>
          <div className="scratchpad-title-row">
            <input
              className="scratchpad-title-input"
              value={activeNote.title}
              placeholder="Note title..."
              onChange={(e) => updateActive({ title: e.target.value })}
            />
            <span className="word-count-badge">{wordCount} words</span>
          </div>

          <textarea
            className="scratchpad-textarea"
            value={activeNote.content}
            onChange={(e) => updateActive({ content: e.target.value })}
            placeholder="Paste raw WhatsApp messages, committee hours, receipts, or quick ideas here while writing your report. Saved automatically in your browser..."
          />

          <div className="scratchpad-footer">
            <button
              type="button"
              className="btn btn-sm"
              disabled={!activeNote.content.trim()}
              onClick={handleCopy}
            >
              {copied ? <Check size={12.5} /> : <Copy size={12.5} />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
            {onSendToAi && (
              <button
                type="button"
                className="btn btn-sm btn-ai-copilot"
                disabled={!activeNote.content.trim()}
                onClick={() =>
                  onSendToAi(
                    `Extract all relevant details (committee members, volunteer hours, attendance, finances, dates, beneficiaries, partners, and descriptions) from these raw notes and fill them cleanly into my active report:\n\n${activeNote.content.trim()}`
                  )
                }
                title="Send these raw notes to Rotaract AI Copilot to auto-fill report tables & prose"
              >
                <Sparkles size={12.5} />
                <span>Send to AI Copilot</span>
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
};
