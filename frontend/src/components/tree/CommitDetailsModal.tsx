import { useEffect, useRef } from "react";
import { FiExternalLink, FiX } from "react-icons/fi";
import type { CommitDay } from "../../hooks/useCommitData";

interface CommitDetailsModalProps {
  selectedCommitDay: CommitDay | null;
  selectedCommitDetails: CommitDay["commits"];
  onClose: () => void;
}

export default function CommitDetailsModal({ selectedCommitDay, selectedCommitDetails, onClose }: CommitDetailsModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (selectedCommitDay) dialog.current?.showModal();
  }, [selectedCommitDay]);

  if (!selectedCommitDay) return null;
  return (
    <dialog className="details" ref={dialog} onClose={onClose} aria-label={selectedCommitDay.date}>
      <button aria-label="Close" onClick={() => dialog.current?.close()}><FiX /></button>
      <h2>{selectedCommitDay.date}</h2>
      <small>{selectedCommitDay.count} {selectedCommitDay.count === 1 ? "commit" : "commits"}</small>
      <div className="results">
        {selectedCommitDetails.map(entry => (
          <a key={entry.url} href={entry.url} target="_blank" rel="noreferrer">
            <span>{entry.message}<small>{entry.repository}</small>
              {entry.timestamp && <time dateTime={entry.timestamp}>{new Date(entry.timestamp).toLocaleString()}</time>}
            </span>
            <FiExternalLink aria-label="Open on GitHub" />
          </a>
        ))}
      </div>
    </dialog>
  );
}
