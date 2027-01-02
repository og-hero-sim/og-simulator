/** The short message in a corner of the page, and the notes about what loading a file changed. */
import type { Settings } from '../settings';
import type { Messages } from './useMessages';

export function MessageToast({ messages: { message, messageLeaving, setMessage }, place }: { messages: Messages; place: Settings['messagePlace'] }) {
  if (!message) return null;
  return (
    <div className={`message-toast panel small at-${place}${message.error ? ' field-error' : ''}${messageLeaving ? ' leaving' : ''}`} role="status">
      <span className="message-sign" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d={message.error ? 'M8 3v6M8 12.6v.1' : 'M3.2 8.4l3.1 3.1 6.5-6.8'} />
        </svg>
      </span>
      <span className="message-words">
        {message.text}
        {message.detail && <span className="muted">{message.detail}</span>}
      </span>
      {message.action && (
        <button className="small" onClick={message.action.run}>
          {message.action.label}
        </button>
      )}
      <button className="icon-button" aria-label="Dismiss the message" onClick={() => setMessage(null)}>
        ✕
      </button>
    </div>
  );
}

export function LoadNotes({ messages: { notice, setNotice } }: { messages: Messages }) {
  if (!notice) return null;
  return (
    <div className={`issue ${notice.notes.some((n) => n.level === 'warning') ? 'warning' : ''} notice`} role="status">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b>{notice.title}</b>
        <button className="small" aria-label="Dismiss" onClick={() => setNotice(null)}>
          ✕
        </button>
      </div>
      <ul>
        {notice.notes.map((n, i) => (
          <li key={i}>{n.message}</li>
        ))}
      </ul>
    </div>
  );
}
