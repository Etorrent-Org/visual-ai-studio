import { Archive, ArchiveRestore, ArrowUpRight, Copy, Layers3, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { Project, ProjectStatus } from "./types";

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" });

const filters = [
  ["all", "Tous"],
  ["active", "En cours"],
  ["Validé", "Validés"],
  ["Archivé", "Archivés"],
] as const;
type Filter = typeof filters[number][0];

const steps: Record<ProjectStatus, string> = {
  Brief: "Reprendre",
  Validé: "Voir le résultat",
  Archivé: "Consulter",
};

const statusStyles: Record<ProjectStatus, string> = {
  Brief: "status--brief",
  Validé: "status--valid",
  Archivé: "status--archived",
};

function normalize(text: string) {
  return text.toLocaleLowerCase("fr-FR").normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

export function ProjectLibrary({
  projects, busy, onCreate, onOpen, onDuplicate, onArchive, onRestore,
}: {
  projects: Project[];
  busy: boolean;
  onCreate: () => void;
  onOpen: (project: Project) => void;
  onDuplicate: (project: Project) => void;
  onArchive: (project: Project) => void;
  onRestore: (project: Project) => void;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const matches = useMemo(() => {
    const needle = normalize(search.trim());
    return projects.filter(({ status, title, brief }) => (
      (filter === "all" || status === (filter === "active" ? "Brief" : filter))
      && normalize(`${title} ${brief.collection} ${brief.style}`).includes(needle)
    ));
  }, [projects, search, filter]);

  return (
    <>
      <header className="page-title-row library-title">
        <div>
          <p className="eyebrow">Atelier visuel</p>
          <h1>Projets</h1>
          <p className="page-subtitle">Retrouvez vos briefs et les visuels prêts à livrer.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="button button--primary" disabled={busy} onClick={onCreate}>
            <Plus size={18} /> Nouveau projet
          </button>
        </div>
      </header>
      <div className="library-toolbar">
        <div className="library-filters" role="group" aria-label="Filtrer par statut">
          {filters.map(([value, label]) => (
            <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>
              {label}
            </button>
          ))}
        </div>
        <label className="search-box">
          <Search size={17} aria-hidden="true" />
          <input type="search" aria-label="Rechercher un projet" placeholder="Nom, collection ou style" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
      </div>
      {matches.length ? (
        <ul className="library-grid" aria-label="Résultats">
          {matches.map((project) => (
            <li className="panel library-card" key={project.id}>
              <div className="library-card__top">
                <span className={`status ${statusStyles[project.status]}`}>{project.status}</span>
                <time dateTime={project.updated_at}>{dateFormat.format(new Date(project.updated_at))}</time>
              </div>
              <h2>{project.title}</h2>
              <p>{[project.brief.collection, project.brief.style].filter(Boolean).join(" · ") || "Sans collection"}</p>
              <div className="library-card__actions">
                <button type="button" className="button button--soft" onClick={() => onOpen(project)} disabled={busy}>
                  {steps[project.status]} <ArrowUpRight size={16} aria-hidden="true" />
                </button>
                <button type="button" className="icon-button" aria-label={`Dupliquer ${project.title}`} title="Dupliquer" onClick={() => onDuplicate(project)} disabled={busy}>
                  <Copy size={17} />
                </button>
                {project.status === "Archivé" ? (
                  <button type="button" className="icon-button" aria-label={`Restaurer ${project.title}`} title="Restaurer" onClick={() => onRestore(project)} disabled={busy}>
                    <ArchiveRestore size={17} />
                  </button>
                ) : (
                  <button type="button" className="icon-button" aria-label={`Archiver ${project.title}`} title="Archiver" onClick={() => onArchive(project)} disabled={busy}>
                    <Archive size={17} />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="panel empty-canvas">
          <Layers3 size={28} aria-hidden="true" />
          <strong>{projects.length ? "Aucun projet trouvé" : "Votre atelier est vide"}</strong>
          <span>{projects.length ? "Essayez une autre recherche ou un autre statut." : "Créez un projet pour préparer votre premier brief."}</span>
        </div>
      )}
    </>
  );
}
