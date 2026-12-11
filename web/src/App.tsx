import {
  ArrowLeft,
  Check,
  ChevronRight,
  Clipboard,
  Copy,
  Download,
  FilePenLine,
  ExternalLink,
  FileArchive,
  FileImage,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  KeyRound,
  Layers3,
  Link2,
  Minus,
  PlugZap,
  Plus,
  Send,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Timer,
  Upload,
  WandSparkles,
  X,
} from "lucide-react";
import {
  type ChangeEvent,
  type DragEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { ApiError, api } from "./api";
import { LIFE_EDITOR_LIMIT, LifeEditorDialog } from "./LifeEditorDialog";
import { ProjectLibrary } from "./ProjectLibrary";
import { ConfirmModal, StorageModal, type ConfirmState } from "./WorkspaceDialogs";
import type {
  BootstrapData,
  Brief,
  DirectoryListing,
  Project,
  SubmissionOutcome,
  ValidationReport,
} from "./types";

type View = "projects" | "brief" | "prompt" | "validation" | "export" | "settings";

type ToastState = {
  tone: "success" | "warning" | "error" | "info";
  message: string;
};

const emptyValidation: ValidationReport = {
  artifacts: [],
  issues: [],
  automatic_checks_passed: false,
  ready: false,
};

const advancedFields: Array<[keyof Brief, string]> = [
  ["intent", "Objectif"],
  ["subject", "Sujet principal"],
  ["setting", "Décor"],
  ["ambience", "Ambiance"],
  ["palette", "Palette"],
  ["lighting", "Lumière"],
  ["materials", "Matières"],
  ["composition", "Composition"],
  ["detail_level", "Niveau de détail"],
  ["required_elements", "Éléments obligatoires"],
  ["forbidden_elements", "Éléments interdits"],
  ["reference_note", "Note de référence"],
];

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (typeof error.detail === "string") return error.detail;
    if (error.detail && typeof error.detail === "object" && "message" in error.detail) {
      return String((error.detail as { message: unknown }).message);
    }
  }
  if (error instanceof Error) return error.message;
  return "Une erreur inattendue est survenue.";
}

function isSimilarCollectionError(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    error.status === 409 &&
    typeof error.detail === "object" &&
    error.detail !== null &&
    "code" in error.detail &&
    (error.detail as { code: unknown }).code === "similar_collection"
  );
}

function sortProjects(projects: Project[]): Project[] {
  return [...projects].sort(
    (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
  );
}

function PageTitle({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-title-row">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p className="page-subtitle">{subtitle}</p>
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </div>
  );
}

type Step = "brief" | "prompt" | "validation" | "export";

function WorkflowRail({ view, project, busy, onStep }: {
  view: View;
  project: Project;
  busy: boolean;
  onStep: (step: Step) => void;
}) {
  const steps: Array<{ key: Step; label: string; icon: ReactNode; enabled: boolean }> = [
    { key: "brief", label: "Brief", icon: <SlidersHorizontal size={17} />, enabled: true },
    { key: "prompt", label: "Prompt", icon: <WandSparkles size={17} />, enabled: !!project.prompt_text && project.status !== "Archivé" },
    { key: "validation", label: "Résultat", icon: <ImageIcon size={17} />, enabled: true },
    { key: "export", label: "Export", icon: <Send size={17} />, enabled: project.status === "Validé" },
  ];
  return (
    <nav className="workflow-rail" aria-label="Étapes du projet">
      {steps.map(({ key, label, icon, enabled }) => (
        <button
          type="button"
          className={`workflow-step ${key === view ? "workflow-step--active" : ""}`}
          key={key}
          aria-current={key === view ? "step" : undefined}
          disabled={!enabled || busy}
          onClick={() => onStep(key)}
        >
          <span className="workflow-step__icon" aria-hidden="true">{icon}</span>
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

export default function App() {
  const [bootstrap, setBootstrap] = useState<BootstrapData | null>(null);
  const [bootstrapError, setBootstrapError] = useState("");
  const [lifeEditorOpen, setLifeEditorOpen] = useState(false);
  const [draftState, setDraftState] = useState<"saved" | "pending" | "saving" | "error">("saved");
  const savedBrief = useRef("");
  const draftRequest = useRef<Promise<Project> | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [currentProject, setCurrentProject] = useState<Project | null>(null);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [view, setView] = useState<View>("projects");
  const [validation, setValidation] = useState<ValidationReport>(emptyValidation);
  const [approved, setApproved] = useState(false);
  const [submission, setSubmission] = useState<SubmissionOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [storage, setStorage] = useState<DirectoryListing | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);
  const [settingsDir, setSettingsDir] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [authHeaderName, setAuthHeaderName] = useState("X-Visual-AI-Token");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [webhookSecretConfigured, setWebhookSecretConfigured] = useState(false);
  const [timeoutSeconds, setTimeoutSeconds] = useState(300);
  const [connectionTest, setConnectionTest] = useState<SubmissionOutcome | null>(null);
  const [collectionHint, setCollectionHint] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const referenceInput = useRef<HTMLInputElement>(null);

  const showToast = (tone: ToastState["tone"], message: string) => {
    setToast({ tone, message });
  };

  const applyBootstrap = (data: BootstrapData) => {
    setBootstrap(data);
    setProjects(sortProjects(data.projects));
    setSettingsDir(data.settings.projects_dir);
    setWebhookUrl(data.settings.webhook_url);
    setAuthHeaderName(data.settings.auth_header_name);
    setWebhookSecretConfigured(data.settings.webhook_secret_configured);
    setTimeoutSeconds(data.settings.timeout_seconds);
  };

  const loadWorkspace = async () => {
    setBootstrapError("");
    try {
      applyBootstrap(await api.bootstrap());
    } catch (error) {
      setBootstrapError(errorMessage(error));
    }
  };

  useEffect(() => {
    void loadWorkspace();
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const input = folderInput.current;
    if (input) input.setAttribute("webkitdirectory", "");
  }, [view]);

  const replaceProject = (project: Project) => {
    setProjects((existing) => {
      const rest = existing.filter((item) => item.id !== project.id);
      return sortProjects([project, ...rest]);
    });
    setCurrentProject((active) => active?.id === project.id ? project : active);
  };

  const refreshCatalog = async () => {
    const data = await api.bootstrap();
    applyBootstrap(data);
  };

  const persistDraft = async (project: Project, draft: Brief, confirmCollection = false) => {
    if (draftRequest.current) {
      await draftRequest.current.catch(() => undefined);
    }
    const snapshot = JSON.stringify(draft);
    if (!confirmCollection && snapshot === savedBrief.current) return api.getProject(project.id);

    setDraftState("saving");
    const request = api.saveBrief(project.id, draft, confirmCollection).then((result) => {
      savedBrief.current = snapshot;
      replaceProject(result.project);
      setCollectionHint([]);
      setDraftState("saved");
      if (result.prompt_invalidated) {
        setValidation(emptyValidation);
        setApproved(false);
        showToast("warning", "Brief modifié. Préparez un nouveau prompt pour cette version.");
      }
      return result.project;
    }).catch((error: unknown) => {
      setDraftState("error");
      if (isSimilarCollectionError(error)) {
        const detail = error.detail as { similar?: string[] };
        setCollectionHint(detail.similar ?? []);
      }
      throw error;
    }).finally(() => {
      if (draftRequest.current === request) draftRequest.current = null;
    });
    draftRequest.current = request;
    return request;
  };

  const dirty = Boolean(brief && JSON.stringify(brief) !== savedBrief.current);

  useEffect(() => {
    if (!currentProject || !brief || view !== "brief" || busy || !dirty || currentProject.status === "Archivé") return;
    const timer = window.setTimeout(() => {
      void persistDraft(currentProject, brief).catch(() => undefined);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [brief, currentProject?.id, view, busy, dirty]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const setProject = (project: Project) => {
    setCurrentProject(project);
    setBrief(structuredClone(project.brief));
    setValidation(emptyValidation);
    setApproved(false);
    setSubmission(null);
    setCollectionHint([]);
    savedBrief.current = JSON.stringify(project.brief);
    setDraftState("saved");
  };

  const createProject = async () => {
    setBusy(true);
    try {
      const project = await api.createProject();
      replaceProject(project);
      setProject(project);
      setView("brief");
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const openProject = async (project: Project) => {
    setBusy(true);
    try {
      const current = await api.getProject(project.id);
      const report = await api.getValidation(current.id);
      setProject(current);
      setValidation(report);
      setApproved(report.ready);
      if (report.ready) setView("export");
      else if (report.artifacts.length || report.issues.length) setView("validation");
      else setView(current.prompt_text && current.status !== "Archivé" ? "prompt" : "brief");
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const duplicateProject = async (project: Project) => {
    setBusy(true);
    try {
      const duplicated = await api.duplicateProject(project.id);
      replaceProject(duplicated);
      showToast("success", `« ${project.title} » a été dupliqué.`);
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const askArchive = (project: Project) => {
    setConfirm({
      title: "Archiver le projet ?",
      body: <p>Le projet « {project.title} » restera disponible dans l’historique.</p>,
      confirmLabel: "Archiver",
      danger: true,
      action: async () => {
        setBusy(true);
        try {
          const archived = await api.archiveProject(project.id);
          replaceProject(archived);
          if (currentProject?.id === project.id) {
            setCurrentProject(null);
            setBrief(null);
            setView("projects");
          }
        } catch (error) {
          showToast("error", errorMessage(error));
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const restoreProject = async (project: Project) => {
    setBusy(true);
    try {
      replaceProject(await api.restoreProject(project.id));
      showToast("success", `« ${project.title} » est de retour dans les projets en cours.`);
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const navigate = async (target: View) => {
    if (busy || target === view) return;
    setBusy(true);
    try {
      let project = currentProject;
      if (view === "brief" && project && brief && (dirty || draftRequest.current)) {
        project = await persistDraft(project, brief);
      }
      if (target === "prompt" && !project?.prompt_text) return;
      if (project && (target === "validation" || target === "export")) {
        const report = await api.getValidation(project.id);
        setValidation(report);
        setApproved(report.ready);
        if (target === "export" && !report.ready) {
          setView("validation");
          return;
        }
      }
      setView(target);
    } catch (error) {
      showToast("warning", `Brouillon à vérifier. ${errorMessage(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const updateBrief = useCallback(<K extends keyof Brief>(key: K, value: Brief[K]) => {
    setDraftState("pending");
    setBrief((previous) => previous ? { ...previous, [key]: value } : previous);
  }, []);

  const applyLifeEditor = useCallback((markdown: string) => {
    updateBrief("raw_idea", markdown);
    setLifeEditorOpen(false);
  }, [updateBrief]);

  const similarCollectionDialog = (
    error: ApiError,
    action: (confirmCollection: boolean) => Promise<void>,
  ) => {
    const detail = error.detail as { similar?: string[] };
    const similar = detail.similar ?? [];
    setCollectionHint(similar);
    setConfirm({
      title: "Collection proche détectée",
      body: (
        <div>
          <p>Valeur(s) proche(s) : {similar.join(", ") || "—"}</p>
          <p>Créer tout de même cette nouvelle collection ?</p>
        </div>
      ),
      confirmLabel: "Créer la collection",
      action: () => action(true),
    });
  };

  const saveBrief = async (confirmCollection = false) => {
    if (!currentProject || !brief) return;
    setBusy(true);
    try {
      await persistDraft(currentProject, brief, confirmCollection);
      showToast("success", "Brouillon enregistré.");
    } catch (error) {
      if (isSimilarCollectionError(error)) {
        similarCollectionDialog(error, saveBrief);
      } else {
        showToast("error", errorMessage(error));
      }
    } finally {
      setBusy(false);
    }
  };

  const preparePrompt = async (confirmCollection = false) => {
    if (!currentProject || !brief) return;
    setBusy(true);
    try {
      await draftRequest.current?.catch(() => undefined);
      const project = await api.preparePrompt(currentProject.id, brief, confirmCollection);
      replaceProject(project);
      setProject(project);
      setView("prompt");
    } catch (error) {
      if (isSimilarCollectionError(error)) {
        similarCollectionDialog(error, preparePrompt);
      } else {
        showToast("error", errorMessage(error));
      }
    } finally {
      setBusy(false);
    }
  };

  const markResultReady = async () => {
    if (!currentProject) return;
    setBusy(true);
    try {
      const report = await api.getValidation(currentProject.id);
      if (!report.artifacts.length && !report.issues.length) {
        replaceProject(await api.markSent(currentProject.id));
      }
      setValidation(report);
      setApproved(report.ready);
      setView("validation");
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const uploadReference = async (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    if (!selected || !currentProject) return;
    setBusy(true);
    try {
      const result = await api.uploadReference(currentProject.id, selected);
      updateBrief("reference_image", result.path);
      showToast("success", `Image de référence sélectionnée : ${result.filename}`);
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setBusy(false);
      event.target.value = "";
    }
  };

  const importFiles = async (files: File[]) => {
    if (!currentProject || !files.length || busy || currentProject.status === "Archivé") return;
    setBusy(true);
    try {
      const report = await api.importArtifacts(currentProject.id, files);
      setValidation(report);
      setApproved(false);
      setSubmission(null);
      replaceProject(await api.getProject(currentProject.id));
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const approveResult = async (checked: boolean) => {
    if (!currentProject) return;
    setBusy(true);
    try {
      const result = await api.approve(currentProject.id, checked);
      replaceProject(result.project);
      setApproved(result.ready);
      if (result.ready) setView("export");
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const copyPrompt = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast("success", "Prompt copié.");
    } catch {
      const prompt = document.querySelector(".prompt-preview");
      const selection = window.getSelection();
      if (prompt && selection) {
        const range = document.createRange();
        range.selectNodeContents(prompt);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      showToast("info", "Copie automatique indisponible. Copiez le texte sélectionné.");
    }
  };

  const exportLocal = async () => {
    if (!currentProject) return;
    setBusy(true);
    try {
      const { blob, filename } = await api.exportProject(currentProject.id, approved);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      showToast("success", "Export local préparé.");
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const submitWebhook = async () => {
    if (!currentProject) return;
    setBusy(true);
    try {
      const outcome = await api.submit(currentProject.id, approved);
      setSubmission(outcome);
      const refreshed = await api.getProject(currentProject.id);
      replaceProject(refreshed);
      setCurrentProject(refreshed);
      showToast(outcome.status === "success" ? "success" : "warning", outcome.message);
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const browseStorage = async (path?: string) => {
    setStorageBusy(true);
    try {
      setStorage(await api.browseStorage(path));
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setStorageBusy(false);
    }
  };

  const saveSettings = async () => {
    setBusy(true);
    try {
      const result = await api.saveSettings({
        projects_dir: settingsDir,
        webhook_url: webhookUrl.trim(),
        auth_header_name: authHeaderName.trim(),
        webhook_secret: webhookSecret,
        timeout_seconds: Number(timeoutSeconds),
      });
      setSettingsDir(result.projects_dir);
      setWebhookSecret("");
      setConnectionTest(null);
      await refreshCatalog();
      showToast("success", "Paramètres enregistrés.");
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const testWebhook = async () => {
    setBusy(true);
    setConnectionTest(null);
    try {
      const outcome = await api.testWebhook();
      setConnectionTest(outcome);
      showToast(
        outcome.status === "success" ? "success" : "warning",
        outcome.message || "Test n8n terminé.",
      );
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  if (!bootstrap) {
    return (
      <div className="loading-screen">
        <img className="loading-et-seal" src="/brand/erwann-seal.svg" alt="Erwann — エルワン" width={56} height={56} />
        <strong>IA Art Studio Pro</strong>
        {bootstrapError ? (
          <>
            <span role="alert">Impossible d’ouvrir l’atelier. {bootstrapError}</span>
            <button type="button" className="button button--soft" onClick={() => void loadWorkspace()}>Réessayer</button>
          </>
        ) : <span role="status">Chargement de l’atelier visuel…</span>}
      </div>
    );
  }

  const referenceName = brief?.reference_image
    ? brief.reference_image.split(/[\\/]/).at(-1)
    : "";

  return (
    <div className="app-shell et-root">

      <aside className="sidebar">
        <div className="brand-lockup">
          <img className="et-seal-image" src="/brand/erwann-seal.svg" alt="Erwann en japonais : エルワン" width={42} height={42} />
          <div>
            <strong>VISUAL AI</strong>
            <span>STUDIO</span>
            <span className="brand-japanese" lang="ja">エルワン</span>
          </div>
        </div>

        <nav aria-label="Navigation principale">
          <button
            type="button"
            aria-label="Projets"
            className={view === "projects" ? "nav-item nav-item--active" : "nav-item"}
            disabled={busy}
            aria-current={view === "projects" ? "page" : undefined}
            onClick={() => void navigate("projects")}
          >
            <Layers3 size={19} />
            <span>Projets</span>
          </button>
          <button
            type="button"
            aria-label="Administration"
            className={view === "settings" ? "nav-item nav-item--active" : "nav-item"}
            disabled={busy}
            aria-current={view === "settings" ? "page" : undefined}
            onClick={() => void navigate("settings")}
          >
            <Settings size={19} />
            <span>Administration</span>
          </button>
        </nav>

      </aside>

      <main className="workspace" aria-busy={busy}>
        {bootstrap.settings.preview && <p className="preview-banner">Préproduction · Intégrations externes désactivées</p>}
        {currentProject && ["brief", "prompt", "validation", "export"].includes(view) ? (
          <div className="project-context">
            <div>
              <span>Version {currentProject.version} · {currentProject.status}</span>
              <strong>{currentProject.title}</strong>
            </div>
            <WorkflowRail view={view} project={currentProject} busy={busy} onStep={(step) => void navigate(step)} />
          </div>
        ) : null}

        <section className="page" key={view}>
        {view === "projects" && (
          <ProjectLibrary
            projects={projects}
            busy={busy}
            onCreate={() => void createProject()}
            onOpen={(project) => void openProject(project)}
            onDuplicate={(project) => void duplicateProject(project)}
            onArchive={askArchive}
            onRestore={(project) => void restoreProject(project)}
          />
        )}

        {view === "brief" && brief && currentProject ? (
          <>
            <PageTitle
              eyebrow="Création"
              title="Brief créatif"
              subtitle="Structurez précisément la demande avant le passage dans Studio Visuel."
            />

            <fieldset className="brief-fields" disabled={busy || currentProject.status === "Archivé"}>
              <div className="format-banner">
                <div className="format-banner__icon"><ImageIcon size={22} /></div>
                <div>
                  <strong>Instagram Feed</strong>
                  <span>
                    canal IA-Art • 1080 × 1350 • 4:5
                  </span>
                </div>
                <span className="format-pill">{brief.post_image_count} visuel{brief.post_image_count > 1 ? "s" : ""}</span>
              </div>

              <div className="brief-grid">
                <div className="panel form-panel">
                  <div className="panel-head panel-head--compact">
                    <div>
                      <span className="eyebrow">Essentiel</span>
                      <h2>Demande</h2>
                    </div>
                  </div>

                  <div className="field-grid field-grid--two">
                    <label className="field">
                      <span>Sortie *</span>
                      <input value="Instagram Feed" readOnly />
                    </label>
                    <label className="field">
                      <span>Nom du projet *</span>
                      <input
                        value={brief.title}
                        onChange={(event) => updateBrief("title", event.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span>Collection / campagne</span>
                      <input
                        list="collection-list"
                        value={brief.collection}
                        onChange={(event) => updateBrief("collection", event.target.value)}
                      />
                      <datalist id="collection-list">
                        {bootstrap.collections.map((item) => (
                          <option value={item.value} key={item.id} />
                        ))}
                      </datalist>
                      {collectionHint.length ? (
                        <small className="field-warning">Proche : {collectionHint.join(", ")}</small>
                      ) : null}
                    </label>
                    <label className="field">
                      <span>Style</span>
                      <input
                        list="style-list"
                        value={brief.style}
                        onChange={(event) => updateBrief("style", event.target.value)}
                      />
                      <datalist id="style-list">
                        {bootstrap.styles.map((style) => <option value={style} key={style} />)}
                      </datalist>
                    </label>
                  </div>

                  <label className="field">
                    <span>Idée / demande *</span>
                    <textarea
                      rows={6}
                      value={brief.raw_idea}
                      onChange={(event) => updateBrief("raw_idea", event.target.value)}
                      placeholder="Décrivez le visuel à créer, son objectif et le résultat attendu…"
                    />
                  </label>

                  {bootstrap.settings.life_editor_url && currentProject.status !== "Archivé" && (
                    <div className="life-editor-entry">
                      <button
                        type="button"
                        className="button button--soft"
                        onClick={() => setLifeEditorOpen(true)}
                        disabled={brief.raw_idea.length > LIFE_EDITOR_LIMIT}
                      >
                        <FilePenLine size={17} /> Modifier dans Life Editor
                      </button>
                      {brief.raw_idea.length > LIFE_EDITOR_LIMIT && (
                        <small>Life Editor accepte jusqu’à 12 000 caractères.</small>
                      )}
                    </div>
                  )}

                  <div className="field-grid field-grid--two">
                    <label className="field">
                      <span>Audience</span>
                      <input value={brief.audience} onChange={(event) => updateBrief("audience", event.target.value)} />
                    </label>
                    <div className="field">
                      <span>Visuels dans le post</span>
                      <div className="image-count-control">
                        <button
                          type="button"
                          onClick={() => updateBrief("post_image_count", Math.max(1, brief.post_image_count - 1))}
                          disabled={brief.post_image_count <= 1}
                        ><Minus size={18} /></button>
                        <strong>{brief.post_image_count}</strong>
                        <button
                          type="button"
                          onClick={() => updateBrief("post_image_count", Math.min(10, brief.post_image_count + 1))}
                          disabled={brief.post_image_count >= 10}
                        ><Plus size={18} /></button>
                        <span>image(s)</span>
                      </div>
                    </div>
                  </div>

                  <label className="field">
                    <span>Texte dans l’image</span>
                    <input
                      value={brief.text_overlay}
                      onChange={(event) => updateBrief("text_overlay", event.target.value)}
                      placeholder="Laisser vide pour aucun texte dans l'image"
                    />
                  </label>

                  <label className="field">
                    <span>Notes</span>
                    <textarea rows={4} value={brief.notes} onChange={(event) => updateBrief("notes", event.target.value)} />
                  </label>
                </div>

                <div className="side-stack">
                  <div className="panel compact-panel">
                    <span className="eyebrow">Format</span>
                    <h2>Cadre de sortie</h2>
                    <div className="field-grid field-grid--three">
                      <label className="field">
                        <span>Largeur</span>
                        <input type="number" value={1080} readOnly />
                      </label>
                      <label className="field">
                        <span>Hauteur</span>
                        <input type="number" value={1350} readOnly />
                      </label>
                      <label className="field">
                        <span>Ratio</span>
                        <input value="4:5" readOnly />
                      </label>
                    </div>
                  </div>

                  <div className="panel compact-panel reference-panel">
                    <span className="eyebrow">Référence</span>
                    <h2>Image de référence</h2>
                    <div className="reference-box">
                      <FileImage size={28} />
                      <div>
                        <strong>{referenceName || "Aucune image"}</strong>
                        <span>{referenceName ? "Référence attachée au brief" : "PNG, JPG ou WebP"}</span>
                      </div>
                      <button type="button" className="button button--soft" onClick={() => referenceInput.current?.click()}>
                        Choisir…
                      </button>
                      <input
                        ref={referenceInput}
                        type="file"
                        accept=".png,.jpg,.jpeg,.webp"
                        hidden
                        onChange={(event) => void uploadReference(event)}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <details className="panel advanced-panel">
                <summary>
                  <div>
                    <span className="eyebrow">Direction créative</span>
                    <strong>Paramètres avancés</strong>
                  </div>
                  <ChevronRight size={20} />
                </summary>
                <div className="advanced-grid">
                  {advancedFields.map(([key, label]) => (
                    <label className="field" key={key}>
                      <span>{label}</span>
                      <input
                        value={String(brief[key] ?? "")}
                        onChange={(event) => updateBrief(key, event.target.value as never)}
                      />
                    </label>
                  ))}
                </div>
              </details>

            </fieldset>
            {currentProject.status !== "Archivé" && <div className="sticky-actions">
              <span className="draft-status" role="status">
                {draftState === "error" ? "Brouillon à vérifier" :
                  draftState === "saving" ? "Enregistrement…" :
                  dirty ? "Modifications en attente" : "Brouillon enregistré"}
              </span>
              <button type="button" className="button button--ghost" onClick={() => void saveBrief()} disabled={busy}>
                Enregistrer le brouillon
              </button>
              <button type="button" className="button button--primary" onClick={() => void preparePrompt()} disabled={busy}>
                <WandSparkles size={18} /> Préparer pour Studio Visuel
              </button>
            </div>}
          </>
        ) : null}

        {view === "prompt" && currentProject ? (
          <>
            <PageTitle
              eyebrow="Étape 2"
              title="Préparation Studio Visuel"
              subtitle="Le prompt de lancement est prêt. Copiez-le dans l’agent Studio Visuel."
            />
            <div className="prompt-layout">
              <div className="panel prompt-panel">
                <div className="panel-head">
                  <div>
                    <span className="eyebrow">Prompt à copier</span>
                    <h2>Version {currentProject.version}</h2>
                  </div>
                  {currentProject.prompt_hash ? (
                    <span className="hash-pill" title={currentProject.prompt_hash}>SHA-256</span>
                  ) : null}
                </div>
                <pre className="prompt-preview">{currentProject.prompt_text}</pre>
                <div className="prompt-actions">
                  <button type="button" className="button button--soft" onClick={() => void copyPrompt(currentProject.prompt_text)}>
                    <Clipboard size={17} /> Copier le prompt
                  </button>
                  {bootstrap.settings.agent_url ? (
                    <button type="button" className="button button--soft" onClick={() => window.open(bootstrap.settings.agent_url, "_blank", "noopener,noreferrer")}>
                      <ExternalLink size={17} /> Ouvrir Studio Visuel
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="panel guide-panel">
                <span className="eyebrow">Mode d’emploi</span>
                <h2>Passage dans ChatGPT</h2>
                <ol className="guide-list">
                  <li><span>1</span><p>Copiez le prompt.</p></li>
                  <li><span>2</span><p>Ouvrez Studio Visuel dans ChatGPT.</p></li>
                  <li><span>3</span><p>Collez le prompt dans la conversation.</p></li>
                  <li><span>4</span><p>Suivez les étapes proposées et validez-les une par une.</p></li>
                  <li><span>5</span><p>Lorsque le résultat est terminé, revenez ici pour importer les fichiers.</p></li>
                </ol>
              </div>
            </div>
            <div className="sticky-actions sticky-actions--spread">
              <button type="button" className="button button--ghost" onClick={() => setView("brief")}>
                <ArrowLeft size={17} /> Retour au brief
              </button>
              <button type="button" className="button button--primary" onClick={() => void markResultReady()} disabled={busy || !currentProject.prompt_text}>
                Résultat prêt — importer les fichiers <ChevronRight size={17} />
              </button>
            </div>
          </>
        ) : null}

        {view === "validation" && currentProject ? (
          <>
            <PageTitle
              eyebrow="Étape 3"
              title="Validation du résultat"
              subtitle="Importez les fichiers générés puis contrôlez le résultat avant validation."
            />

            {validation.artifacts.length || validation.issues.length ? (
              <>
                <div className="gallery-section">
                  <div className="section-heading">
                    <span className="eyebrow">Galerie</span>
                    <h2>Aperçu des images</h2>
                  </div>
                  <div className="gallery-grid">
                    {validation.artifacts.filter((item) => item.artifact_type === "image").map((artifact) => (
                      <figure className="image-card" key={artifact.id}>
                        <a href={artifact.preview_url} target="_blank" rel="noreferrer" aria-label={`Ouvrir ${artifact.filename} dans un nouvel onglet`}>
                          <img src={artifact.preview_url} alt={artifact.filename} loading="lazy" decoding="async" />
                        </a>
                        <figcaption>{artifact.filename}</figcaption>
                      </figure>
                    ))}
                    {!validation.artifacts.some((item) => item.artifact_type === "image") ? (
                      <div className="empty-state"><ImageIcon size={28} /><strong>Aucune image disponible</strong></div>
                    ) : null}
                  </div>
                </div>
                <div className="validation-grid">
                  <div className="panel validation-list-panel">
                    <div className="panel-head panel-head--compact">
                      <div>
                        <span className="eyebrow">Contrôles</span>
                        <h2>Rapport</h2>
                      </div>
                      <span className={validation.automatic_checks_passed ? "check-pill check-pill--ok" : "check-pill check-pill--error"}>
                        {validation.automatic_checks_passed ? <Check size={15} /> : <X size={15} />}
                        {validation.automatic_checks_passed ? "Conforme" : "À corriger"}
                      </span>
                    </div>
                    <div className="validation-lines">
                      {validation.automatic_checks_passed ? (
                        <div className="validation-line validation-line--ok"><Check size={16} /> Contrôles automatiques conformes.</div>
                      ) : null}
                      {validation.issues.map((issue, index) => (
                        <div className={`validation-line ${issue.blocking ? "validation-line--error" : "validation-line--warning"}`} key={`${issue.code}-${index}`}>
                          {issue.blocking ? <X size={16} /> : <span>!</span>}
                          {issue.message}
                        </div>
                      ))}
                      {validation.artifacts.map((artifact) => (
                        <div className="artifact-line" key={artifact.id}>
                          {artifact.artifact_type === "image" ? <FileImage size={16} /> : <FileArchive size={16} />}
                          <span>{artifact.filename}</span>
                          {artifact.width && artifact.height ? <small>{artifact.width} × {artifact.height}</small> : null}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="panel approval-panel">
                    <span className="eyebrow">Validation humaine</span>
                    <h2>Décision finale</h2>
                    <p>La validation reste volontairement explicite avant export ou envoi n8n.</p>
                    <label className={`approval-toggle ${approved ? "approval-toggle--checked" : ""}`}>
                      <input
                        type="checkbox"
                        checked={approved}
                        disabled={busy || !validation.automatic_checks_passed || currentProject.status === "Archivé"}
                        onChange={(event) => void approveResult(event.target.checked)}
                      />
                      <strong>Je valide ce résultat</strong>
                    </label>
                  </div>
                </div>

              </>
            ) : currentProject.status === "Archivé" ? (
              <div className="empty-canvas"><strong>Aucun résultat importé</strong></div>
            ) : null}
            {currentProject.status !== "Archivé" && <div
              className="drop-zone"
              onDragOver={(event: DragEvent<HTMLDivElement>) => event.preventDefault()}
              onDrop={(event: DragEvent<HTMLDivElement>) => {
                event.preventDefault();
                void importFiles(Array.from(event.dataTransfer.files));
              }}
            >
              <div className="drop-zone__icon"><Upload size={28} /></div>
              <div>
                <strong>{validation.artifacts.length ? "Importer un nouveau paquet" : "Déposez ici les fichiers générés"}</strong>
                <span>PNG, JPG, WebP, Markdown, TXT et JSON</span>
              </div>
              <div className="drop-zone__actions">
                <button type="button" className="button button--soft" onClick={() => fileInput.current?.click()}>
                  Choisir des fichiers…
                </button>
                <button type="button" className="button button--soft" onClick={() => folderInput.current?.click()}>
                  Choisir un dossier…
                </button>
              </div>
              <input
                ref={fileInput}
                type="file"
                multiple
                accept=".png,.jpg,.jpeg,.webp,.md,.txt,.json"
                hidden
                onChange={(event) => {
                  void importFiles(Array.from(event.target.files ?? []));
                  event.target.value = "";
                }}
              />
              <input
                ref={folderInput}
                type="file"
                multiple
                hidden
                onChange={(event) => {
                  void importFiles(Array.from(event.target.files ?? []));
                  event.target.value = "";
                }}
              />
            </div>}

          </>
        ) : null}

        {view === "export" && currentProject ? (
          <>
            <PageTitle
              eyebrow="Étape 4"
              title="Export"
              subtitle="Exportez le résultat localement ou utilisez le webhook n8n existant."
            />
            <div className="export-grid">
              <div className="panel export-panel">
                <div className="export-hero">
                  <div className="export-hero__icon"><Check size={26} /></div>
                  <div>
                    <span className="eyebrow">Projet validé</span>
                    <h2>{currentProject.title}</h2>
                    <p>Version {currentProject.version}</p>
                  </div>
                </div>
                <div className="export-files">
                  {validation.artifacts.map((artifact) => (
                    <div key={artifact.id}>
                      {artifact.artifact_type === "image" ? <FileImage size={17} /> : <FileArchive size={17} />}
                      <span>{artifact.filename}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="panel delivery-panel">
                <span className="eyebrow">Livraison</span>
                <h2>Destination</h2>
                <button type="button" className="delivery-action" onClick={() => void exportLocal()} disabled={busy || !approved}>
                  <span className="delivery-action__icon"><Download size={21} /></span>
                  <span><strong>Exporter localement</strong><small>Télécharger le paquet complet</small></span>
                  <ChevronRight size={18} />
                </button>
                <button
                  type="button"
                  className="delivery-action"
                  onClick={() => void submitWebhook()}
                  disabled={busy || !approved || !bootstrap.settings.webhook_configured}
                >
                  <span className="delivery-action__icon delivery-action__icon--n8n"><Send size={21} /></span>
                  <span>
                    <strong>Envoyer au webhook</strong>
                    <small>{bootstrap.settings.preview ? "Désactivé en préproduction" : bootstrap.settings.webhook_configured ? "n8n configuré" : "Webhook non configuré"}</small>
                  </span>
                  <ChevronRight size={18} />
                </button>
              </div>
            </div>

            {submission ? (
              <div className={`submission-result ${submission.status === "success" ? "submission-result--ok" : "submission-result--error"}`}>
                <strong>{submission.message}</strong>
                {submission.execution_id ? <span>Exécution distante : {submission.execution_id}</span> : null}
                {submission.remote_url ? <a href={submission.remote_url} target="_blank" rel="noreferrer">{submission.remote_url}</a> : null}
                {submission.unknown ? <span>Le statut distant est inconnu.</span> : null}
              </div>
            ) : null}
          </>
        ) : null}

        {view === "settings" ? (
          <>
            <PageTitle
              eyebrow="Administration"
              title="Paramètres"
              subtitle="Gérez le stockage local et la connexion n8n sans modifier le fichier .env."
            />
            <div className="settings-wrap">
              <div className="panel settings-card">
                <div className="settings-icon"><FolderOpen size={26} /></div>
                <div className="settings-copy">
                  <span className="eyebrow">Stockage local</span>
                  <h2>Dossier des projets</h2>
                  <p>Emplacement utilisé par IA Art Studio Pro pour conserver les projets et leurs fichiers.</p>
                </div>
                <div className="settings-field">
                  <input value={settingsDir} readOnly />
                  <button type="button" className="button button--soft" onClick={() => void browseStorage(settingsDir)}>
                    <Folder size={17} /> Choisir…
                  </button>
                </div>
                <div className="settings-hint">
                  Les données restent dans le volume Docker monté sous {bootstrap.settings.storage_root}.
                </div>
              </div>

              <div className="panel settings-card settings-card--admin">
                <div className="settings-icon settings-icon--cyan"><PlugZap size={26} /></div>
                <div className="settings-copy">
                  <span className="eyebrow">Automatisation</span>
                  <h2>Connexion n8n → Notion</h2>
                  <p>IA Art Studio Pro envoie ici le paquet Instagram. Les flux suivants démarrent ensuite depuis Notion.</p>
                </div>
                <span className={`settings-status ${bootstrap.settings.webhook_configured ? "settings-status--ok" : "settings-status--off"}`}>
                  <span />
                  {bootstrap.settings.webhook_configured ? "Webhook configuré" : "Webhook non configuré"}
                </span>

                <div className="settings-form-grid">
                  <label className="field">
                    <span><Link2 size={13} /> URL du webhook n8n</span>
                    <input
                      type="url"
                      value={webhookUrl}
                      onChange={(event) => setWebhookUrl(event.target.value)}
                      placeholder="http://192.168.x.x:5678/webhook/ia-art-import-notion-hub"
                      autoComplete="url"
                    />
                  </label>
                  <label className="field">
                    <span><KeyRound size={13} /> Nom du header d’authentification</span>
                    <input
                      value={authHeaderName}
                      onChange={(event) => setAuthHeaderName(event.target.value)}
                      placeholder="X-Visual-AI-Token"
                      autoComplete="off"
                    />
                  </label>
                  <label className="field">
                    <span><KeyRound size={13} /> Secret du webhook</span>
                    <input
                      type="password"
                      value={webhookSecret}
                      onChange={(event) => setWebhookSecret(event.target.value)}
                      placeholder={webhookSecretConfigured ? "Laisser vide pour conserver le secret" : "Saisir le secret n8n"}
                      autoComplete="new-password"
                    />
                    <small className="settings-field-note">
                      {webhookSecret ? "Nouveau secret prêt à être enregistré." : webhookSecretConfigured ? "Un secret est déjà enregistré. Il n’est jamais affiché." : "Aucun secret enregistré."}
                    </small>
                  </label>
                  <label className="field">
                    <span><Timer size={13} /> Délai maximal (secondes)</span>
                    <input
                      type="number"
                      min={1}
                      max={300}
                      step={1}
                      value={timeoutSeconds}
                      onChange={(event) => setTimeoutSeconds(Number(event.target.value))}
                    />
                  </label>
                </div>

                {connectionTest ? (
                  <div className={`submission-result ${connectionTest.status === "success" ? "submission-result--ok" : "submission-result--error"}`}>
                    <strong>{connectionTest.status === "success" ? "Connexion n8n opérationnelle" : "Connexion n8n en échec"}</strong>
                    <span>{connectionTest.message}</span>
                    {connectionTest.http_status ? <span>HTTP {connectionTest.http_status}</span> : null}
                  </div>
                ) : null}

                <div className="settings-hint">
                  Enregistrez les valeurs avant de lancer le test. Elles sont conservées dans le volume de l’application, pas dans le fichier .env.
                </div>
                <div className="settings-actions settings-actions--inline">
                  <button type="button" className="button button--soft" onClick={() => void testWebhook()} disabled={busy || !bootstrap.settings.webhook_configured}>
                    <PlugZap size={17} /> Tester la connexion
                  </button>
                  <button type="button" className="button button--primary" onClick={() => void saveSettings()} disabled={busy || bootstrap.settings.preview}>
                    Enregistrer la configuration
                  </button>
                </div>
              </div>

            </div>
          </>
        ) : null}
        </section>
      </main>

      {busy ? <div className="busy-indicator"><span /><small>Traitement…</small></div> : null}

      {toast && (
        <div role={toast.tone === "error" ? "alert" : "status"} className={`toast toast--${toast.tone}`}>
          {toast.message}
        </div>
      )}

      {lifeEditorOpen && view === "brief" && brief && currentProject && bootstrap.settings.life_editor_url && (
        <LifeEditorDialog
          url={bootstrap.settings.life_editor_url}
          projectId={currentProject.id}
          title={brief.title || currentProject.title}
          markdown={brief.raw_idea}
          onApply={applyLifeEditor}
          onClose={() => setLifeEditorOpen(false)}
        />
      )}
      <ConfirmModal state={confirm} onClose={() => setConfirm(null)} />
      <StorageModal
        listing={storage}
        busy={storageBusy}
        onBrowse={browseStorage}
        onChoose={(path) => {
          setSettingsDir(path);
          setStorage(null);
        }}
        onClose={() => setStorage(null)}
      />
    </div>
  );
}
