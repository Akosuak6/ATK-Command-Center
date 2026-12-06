import { useState, type ReactNode } from 'react';
import { IconCheck, IconTrash } from './Icons';

// Numbered check rows, used for to-dos, goals and the bucket list: tap the text to edit it,
// tap the box to check it off. Checked rows tuck away under "Show done", where Put it back returns them
// and the bin deletes them; with keepDone they stay in the list instead.

export interface CheckItem { id: string; text: string; done: boolean; tag?: string; sub?: string }

export function CheckBox({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" className={`crow-box${on ? ' on' : ''}`} aria-pressed={on} aria-label={label} onClick={onClick}>
      {on && <IconCheck size={16} />}
    </button>
  );
}

export function CheckRow({ num, text, done, tag, sub, onToggle, onEdit, onDelete, onOpen, extra }: {
  num?: string; text: string; done: boolean; tag?: string; sub?: string;
  onToggle: () => void; onEdit?: (text: string) => void; onDelete?: () => void; onOpen?: () => void; extra?: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const save = () => {
    const t = draft.trim();
    setEditing(false);
    if (!t) { onDelete?.(); return; }
    if (t !== text) onEdit?.(t);
  };
  return (
    <div className={`crow${done ? ' done' : ''}`}>
      {num && <span className="crow-num" aria-hidden="true">{num}</span>}
      {editing ? (
        <span className="crow-edit">
          <input autoFocus className="field" value={draft} aria-label="Edit text" onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { setDraft(text); setEditing(false); } }} onBlur={save} />
          {onDelete && (
            <button type="button" className="icon-btn" style={{ border: 'none', background: 'transparent' }} aria-label={`Delete ${text}`}
              onMouseDown={(e) => e.preventDefault()} onClick={() => { setEditing(false); onDelete(); }}>
              <IconTrash />
            </button>
          )}
        </span>
      ) : (
        <button type="button" className="crow-text" onClick={() => { if (onOpen) onOpen(); else if (onEdit) { setDraft(text); setEditing(true); } else onToggle(); }}
          aria-label={onOpen ? `Open ${text}` : onEdit ? `Edit ${text}` : `${done ? 'Mark not done' : 'Check off'} ${text}`}>
          <span>{text}</span>
          {sub && <span className="crow-sub">{sub}</span>}
        </button>
      )}
      {!editing && extra}
      {!editing && tag && <span className="crow-tag">{tag}</span>}
      {!editing && done && onDelete && (
        <button type="button" className="icon-btn crow-del" aria-label={`Delete ${text}`} onClick={onDelete}><IconTrash /></button>
      )}
      {!editing && <CheckBox on={done} label={done ? `Mark ${text} not done` : `Check off ${text}`} onClick={onToggle} />}
    </div>
  );
}

export function CheckRows({ items, onToggle, onEdit, onDelete, onOpen, onAdd, addLabel, addExtra, empty, doneLabel = 'Show done', keepDone }: {
  items: CheckItem[];
  onToggle: (id: string) => void;
  onEdit?: (id: string, text: string) => void;
  onDelete?: (id: string) => void;
  onOpen?: (id: string) => void; // tapping the text opens the item instead of editing it in place
  onAdd?: (text: string) => void;
  addLabel?: string;
  addExtra?: ReactNode; // shown beside Add while you type, like a kind picker
  empty?: string;
  doneLabel?: string;
  keepDone?: boolean; // checked rows stay in the list, ready to uncheck or delete, instead of tucking away
}) {
  const [draft, setDraft] = useState('');
  const [showDone, setShowDone] = useState(false);
  const open = keepDone ? [...items.filter((i) => !i.done), ...items.filter((i) => i.done)] : items.filter((i) => !i.done);
  const done = keepDone ? [] : items.filter((i) => i.done);
  const add = () => {
    const t = draft.trim();
    if (!t || !onAdd) return;
    onAdd(t);
    setDraft('');
  };
  return (
    <div className="crows">
      {open.map((i, n) => (
        <CheckRow key={i.id} num={String(n + 1).padStart(2, '0')} text={i.text} done={i.done} tag={i.tag} sub={i.sub}
          onToggle={() => onToggle(i.id)} onEdit={onEdit ? (t) => onEdit(i.id, t) : undefined} onDelete={onDelete ? () => onDelete(i.id) : undefined}
          onOpen={onOpen ? () => onOpen(i.id) : undefined} />
      ))}
      {open.length === 0 && empty && <p className="empty">{empty}</p>}
      {onAdd && (
        <form className="crow crow-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <span className="crow-num" aria-hidden="true">+</span>
          <label className="sr" htmlFor={`add-${addLabel}`}>{addLabel}</label>
          <input id={`add-${addLabel}`} className="crow-input" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={addLabel} />
          {draft.trim() && addExtra}
          {draft.trim() && <button type="submit" className="btn2">Add</button>}
        </form>
      )}
      {done.length > 0 && (
        <button type="button" className="btn-text crow-more" onClick={() => setShowDone((x) => !x)}>
          {showDone ? 'Hide done' : `${doneLabel} (${done.length})`}
        </button>
      )}
      {showDone && done.map((i) => (
        <div key={i.id} className="crow done">
          {onOpen ? (
            <button type="button" className="crow-text" onClick={() => onOpen(i.id)} aria-label={`Open ${i.text}`}><span>{i.text}</span>{i.sub && <span className="crow-sub">{i.sub}</span>}</button>
          ) : (
            <span className="crow-text" style={{ cursor: 'default' }}><span>{i.text}</span>{i.sub && <span className="crow-sub">{i.sub}</span>}</span>
          )}
          <button type="button" className="btn-text" onClick={() => onToggle(i.id)}>Put it back</button>
          {onDelete && <button type="button" className="icon-btn crow-del" aria-label={`Delete ${i.text}`} onClick={() => onDelete(i.id)}><IconTrash /></button>}
        </div>
      ))}
    </div>
  );
}
