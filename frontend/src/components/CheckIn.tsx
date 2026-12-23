import { useState } from "react";
import { FiCheck, FiPlus } from "react-icons/fi";
import type { CheckIns } from "../utils/activity";

interface CheckInProps {
  today: string;
  entries: CheckIns;
  onChange: (entries: CheckIns) => void;
}

export default function CheckIn({ today, entries, onChange }: CheckInProps) {
  const [note, setNote] = useState("");
  const checkedIn = Object.hasOwn(entries, today);
  const previous = Object.keys(entries).filter(date => date !== today).sort().reverse();

  function entry(date: string) {
    return (
      <div className="check-entry" key={date}>
        <span><strong>{date === today ? "Today" : date}</strong> {entries[date]}</span>
        <button onClick={() => {
          const next = { ...entries };
          delete next[date];
          onChange(next);
        }}>Undo</button>
      </div>
    );
  }

  return (
    <details className="check-in" id="check-in">
      <summary>{checkedIn ? <><FiCheck aria-hidden />Checked in today</> : <><FiPlus aria-hidden />Manual check-in</>}</summary>
      {checkedIn ? entry(today) : (
        <form onSubmit={event => {
          event.preventDefault();
          onChange({ ...entries, [today]: note.trim() });
          setNote("");
        }}>
          <input value={note} onChange={event => setNote(event.target.value)}
            maxLength={160} aria-label="What I learned (optional)" placeholder="What I learned (optional)" />
          <button className="login">I coded today</button>
        </form>
      )}
      <small>Check-ins are saved only in this browser.</small>
      {previous.length > 0 && (
        <details>
          <summary>Past check-ins ({previous.length})</summary>
          {previous.map(entry)}
        </details>
      )}
    </details>
  );
}
