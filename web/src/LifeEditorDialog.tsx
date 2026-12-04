import { X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Modal } from "./WorkspaceDialogs";

export const LIFE_EDITOR_LIMIT = 12_000;

export function LifeEditorDialog({ url, projectId, title, markdown, onApply, onClose }: {
  url: string;
  projectId: string;
  title: string;
  markdown: string;
  onApply: (markdown: string) => void;
  onClose: () => void;
}) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const documentId = `visual-ai-studio-${projectId}`;
  const src = new URL(url);
  const origin = src.origin;
  const canEmbed = origin !== window.location.origin &&
    (window.location.protocol !== "https:" || src.protocol === "https:");
  src.searchParams.set("documentId", documentId);
  src.searchParams.set("parentOrigin", window.location.origin);

  useLayoutEffect(() => {
    if (!canEmbed) return;
    let initialized = false;
    const timeout = window.setTimeout(() => setStatus("unavailable"), 8_000);
    const receive = (event: MessageEvent) => {
      const editor = iframe.current?.contentWindow;
      if (!editor || event.source !== editor || event.origin !== origin) return;
      const message = event.data;
      if (message?.documentId !== documentId) return;

      if (message.type === "life-editor:ready") {
        editor.postMessage({
          type: "life-editor:setDocument",
          documentId,
          title,
          markdown,
        }, origin);
        initialized = true;
        window.clearTimeout(timeout);
        setStatus("ready");
      } else if (initialized && message.type === "life-editor:action" && message.action === "apply") {
        const document = message.document;
        if (
          document?.schema === "life-editor/1" &&
          document.documentId === documentId &&
          typeof document.markdown === "string" &&
          document.markdown.length <= LIFE_EDITOR_LIMIT
        ) {
          onApply(document.markdown);
        }
      }
    };
    window.addEventListener("message", receive);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("message", receive);
    };
  }, [canEmbed, documentId, markdown, onApply, origin, title]);

  return (
    <Modal onClose={onClose} className="life-editor-dialog">
      <div className="modal__head">
        <h2 id="modal-heading">Life Editor</h2>
        <button className="icon-button" type="button" aria-label="Fermer Life Editor" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      {!canEmbed ? (
        <p className="modal__body" role="alert">
          Life Editor doit être accessible sur une origine distincte, en HTTPS si le Studio utilise HTTPS.
        </p>
      ) : (
        <>
          <div className="life-editor-help" aria-live="polite">
            {status === "loading" && "Connexion à Life Editor…"}
            {status === "ready" && "Utilisez le bouton éclair pour reporter le texte dans « Idée / demande »."}
            {status === "unavailable" && "Life Editor ne répond pas. Vérifiez son accès et l’origine autorisée."}
          </div>
          <iframe
            ref={iframe}
            className="life-editor-frame"
            title="Éditeur du brief"
            src={src.href}
            sandbox="allow-scripts allow-same-origin allow-downloads"
            referrerPolicy="no-referrer"
          />
        </>
      )}
    </Modal>
  );
}
