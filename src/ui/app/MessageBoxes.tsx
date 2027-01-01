/** The short message in a corner of the page, and the notes about what loading a file changed. */
import type { Settings } from '../settings';
import type { Messages } from './useMessages';

export function MessageToast({ messages: { message, messageLeaving, setMessage }, place }: { messages: Messages; place: Settings['messagePlace'] }) {
  if (!message) return null;
  return (
    <div className={`message-toast panel small at-${place}${message.error ? ' field-error' : ''}${messageLeaving ? ' leaving' : ''}`} role="status">
      <span>{message.text}</span>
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
