import { useEffect, useRef } from "react";
import { FiExternalLink, FiX } from "react-icons/fi";
import type { CommitDay } from "../../hooks/useCommitData";

interface CommitDetailsModalProps {
  selectedCommitDay: CommitDay | null;
  selectedCommitDetails: CommitDay["commits"];
  status?: string;
  onRetry?: () => void;
  onClose: () => void;
}

export default function CommitDetailsModal({ selectedCommitDay, selectedCommitDetails, status, onRetry, onClose }: CommitDetailsModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const isOpen = !!selectedCommitDay;
  useEffect(() => {
    if (isOpen) dialog.current?.showModal();
  }, [isOpen]);

  if (!selectedCommitDay) return null;
  const { contributions, count } = selectedCommitDay;
  const summary = contributions !== undefined
    ? `${contributions.toLocaleString()} ${contributions === 1 ? "contribution" : "contributions"}`
    : count ? `${count} ${count === 1 ? "commit" : "commits"}` : "Active day";
  return (
    <dialog className="details" ref={dialog} onClose={onClose} aria-label={selectedCommitDay.date}>
      <button aria-label="Close" onClick={() => dialog.current?.close()}><FiX /></button>
      <h2>{selectedCommitDay.date}</h2>
      <small>{summary}</small>
      {status && <p role="status">{status}{onRetry && <> <button className="retry" onClick={onRetry}>Retry</button></>}</p>}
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
