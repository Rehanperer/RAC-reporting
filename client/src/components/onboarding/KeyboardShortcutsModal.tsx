import React from 'react';
import { Keyboard, X } from 'lucide-react';

export interface ShortcutItem {
  keys: string;
  label: string;
}

export interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Files, Cloud & Export',
    items: [
      { keys: '⌘/Ctrl + S', label: 'Save / Sync report now' },
      { keys: '⌘/Ctrl + E', label: 'Audit & Export DOCX' },
      { keys: '⌘/Ctrl + Shift + I', label: 'Import existing Word report (.docx)' },
      { keys: '⌘/Ctrl + Shift + E', label: 'Export JSON backup' },
      { keys: '⌘/Ctrl + P', label: 'Print / Save as PDF' },
      { keys: '⌘/Ctrl + K', label: 'Open Global Command Palette (Search Reports, AI & Actions)' },
      { keys: 'Alt + H', label: 'Open Version History (Time Machine) & Activity Trail' },
      { keys: '⌘/Ctrl + Shift + S', label: 'Refresh latest from Cloud' },
    ],
  },
  {
    title: 'Section Navigation',
    items: [
      { keys: 'Alt + 0', label: 'Cover Page' },
      { keys: 'Alt + 1 – 8', label: 'Sections 01 to 08' },
      { keys: 'Alt + 9', label: 'Annual Report Summary' },
      { keys: 'Alt + ↓ / ↑', label: 'Next / Previous section' },
    ],
  },
  {
    title: 'Views & Tools',
    items: [
      { keys: 'Alt + I', label: 'Toggle Rotaract AI Copilot' },
      { keys: 'Alt + D', label: 'Toggle Data Entry / Design Mode' },
      { keys: '⌘/Ctrl + \\', label: 'Toggle Focus / Zen Mode' },
      { keys: 'Alt + A', label: 'Open Smart Pre-Submission Audit' },
      { keys: 'Alt + U', label: 'Open Club Directory' },
      { keys: 'Alt + L / R', label: 'Toggle Left Sidebar / Right Pane' },
      { keys: 'Alt + T', label: 'Cycle Light / Dark / System theme' },
      { keys: '⌘/Ctrl + / or ?', label: 'Show this Shortcuts cheat sheet' },
      { keys: 'Esc', label: 'Close dialog or deselect item' },
    ],
  },
  {
    title: 'Multitasking & Windows',
    items: [
      { keys: 'Alt + S', label: 'Toggle Dual Split Report / Section View' },
      { keys: 'Alt + N', label: 'Toggle Floating Scratchpad & Notes' },
      { keys: 'Alt + W', label: 'Auto-Tile all floating windows' },
      { keys: 'Alt + [ / ]', label: 'Snap active floating window Left / Right' },
    ],
  },
  {
    title: 'Design Mode Canvas',
    items: [
      { keys: '⌘/Ctrl + Z', label: 'Undo layout or style change' },
      { keys: '⌘/Ctrl + Shift + Z', label: 'Redo layout or style change' },
      { keys: '↑ ↓ ← →', label: 'Nudge selected item (Shift = fine)' },
      { keys: 'Delete / Backspace', label: 'Remove selected item or graphic' },
      { keys: '+ / - / 0', label: 'Zoom in, zoom out, or Fit page' },
    ],
  },
];

interface KeyboardShortcutsModalProps {
  onClose: () => void;
}

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({ onClose }) => {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Keyboard size={16} style={{ color: 'var(--accent)' }} />
            <strong>Keyboard Shortcuts</strong>
          </div>
          <button type="button" className="btn btn-sm btn-icon" onClick={onClose} aria-label="Close shortcuts">
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          <div className="shortcuts-modal-grid">
            {SHORTCUT_GROUPS.map((group) => (
              <div key={group.title} className="shortcuts-group-card">
                <div className="shortcuts-group-title">{group.title}</div>
                <div className="shortcuts-list">
                  {group.items.map((item) => (
                    <div key={item.keys} className="shortcut-row">
                      <span>{item.label}</span>
                      <kbd className="shortcut-kbd">{item.keys}</kbd>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)', marginRight: 'auto' }}>
            On macOS, <strong>Alt</strong> is the <strong>Option (⌥)</strong> key.
          </span>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
