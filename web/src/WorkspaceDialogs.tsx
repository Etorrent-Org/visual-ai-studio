import { ChevronLeft, ChevronRight, Folder, FolderOpen, X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import type { DirectoryListing } from "./types";

export type ConfirmState = {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  action: () => Promise<void> | void;
};

function IconButton({
  children,
  onClick,
  title,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  title: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="icon-button"
      onClick={onClick}
      title={title}
      aria-label={title}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

export function Modal({ children, onClose, wide, className }: {
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={`modal ${wide ? "modal--folder" : ""} ${className ?? ""}`}
      aria-labelledby="modal-heading"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right ||
              event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
        }
      }}
    >
      {children}
    </dialog>
  );
}

export function ConfirmModal({
  state,
  onClose,
}: {
  state: ConfirmState | null;
  onClose: () => void;
}) {
  if (!state) return null;
  return (
    <Modal onClose={onClose}>
      <div className="modal__head">
        <h2 id="modal-heading">{state.title}</h2>
        <IconButton onClick={onClose} title="Fermer">
          <X size={18} />
        </IconButton>
      </div>
      <div className="modal__body">{state.body}</div>
      <div className="modal__actions">
        <button type="button" className="button button--ghost" onClick={onClose}>
          Annuler
        </button>
        <button
          type="button"
          className={`button ${state.danger ? "button--danger" : "button--primary"}`}
          onClick={async () => {
            const action = state.action;
            onClose();
            await action();
          }}
        >
          {state.confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function StorageModal({
  listing,
  busy,
  onBrowse,
  onChoose,
  onClose,
}: {
  listing: DirectoryListing | null;
  busy: boolean;
  onBrowse: (path: string) => Promise<void>;
  onChoose: (path: string) => void;
  onClose: () => void;
}) {
  if (!listing) return null;
  return (
    <Modal onClose={onClose} wide>
      <div className="modal__head">
        <div>
          <div className="eyebrow">Volume Docker</div>
          <h2 id="modal-heading">Choisir le dossier des projets</h2>
        </div>
        <IconButton onClick={onClose} title="Fermer">
          <X size={18} />
        </IconButton>
      </div>
      <div className="folder-current">
        <FolderOpen size={18} />
        <span>{listing.current}</span>
      </div>
      <div className="folder-grid">
        {listing.current !== listing.root ? (
          <button
            type="button"
            className="folder-card folder-card--parent"
            onClick={() => void onBrowse(listing.parent)}
            disabled={busy}
          >
            <ChevronLeft size={20} />
            <span>Dossier parent</span>
          </button>
        ) : null}
        {listing.children.map((child) => (
          <button
            type="button"
            className="folder-card"
            key={child.path}
            onClick={() => void onBrowse(child.path)}
            disabled={busy}
          >
            <Folder size={22} />
            <span>{child.name}</span>
            <ChevronRight size={17} />
          </button>
        ))}
        {!listing.children.length && listing.current === listing.root ? (
          <div className="empty-note">Aucun sous-dossier disponible.</div>
        ) : null}
      </div>
      <div className="modal__actions">
        <button type="button" className="button button--ghost" onClick={onClose}>
          Annuler
        </button>
        <button
          type="button"
          className="button button--primary"
          onClick={() => onChoose(listing.current)}
        >
          Utiliser ce dossier
        </button>
      </div>
    </Modal>
  );
}
