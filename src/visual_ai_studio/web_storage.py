from pathlib import Path, PurePosixPath

from fastapi import HTTPException, UploadFile

from visual_ai_studio.application import ApplicationContext
from visual_ai_studio.domain.models import Artifact, Project, ValidationIssue, ValidationReport
from visual_ai_studio.domain.validators import sha256_file, validate_artifact_package


def store_upload(upload: UploadFile, target: Path, max_bytes: int) -> None:
    if upload.size is not None and upload.size > max_bytes:
        raise HTTPException(
            status_code=413, detail=f"{target.name} dépasse la limite de taille autorisée."
        )
    with upload.file as source, target.open("xb") as destination:
        remaining = max_bytes
        while chunk := source.read(1024 * 1024):
            remaining -= len(chunk)
            if remaining < 0:
                raise HTTPException(
                    status_code=413, detail=f"{target.name} dépasse la limite de taille autorisée."
                )
            destination.write(chunk)


def _version_parts(project: Project) -> tuple[str, str, str]:
    return str(project.id), f"v{project.version}", "artifacts"


def artifact_path(
    context: ApplicationContext, root: Path, project: Project, artifact: Artifact
) -> Path | None:
    version = _version_parts(project)
    historical = PurePosixPath(artifact.local_path.as_posix().replace(chr(92), "/"))
    parts = historical.parts
    if artifact.filename != historical.name:
        return None

    if parts[-4:-1] == version:
        relative = parts[-4:]
    elif parts[-5:-2] == version and parts[-2].startswith("import-"):
        relative = parts[-5:]
    else:
        return None
    if any(part in {"..", "."} for part in relative):
        return None

    canonical = context.settings.projects_dir.joinpath(*relative)
    for candidate in (artifact.local_path, canonical):
        resolved = candidate.resolve()
        if (
            resolved.is_relative_to(root)
            and resolved.parts[-len(relative):] == relative
            and resolved.is_file()
        ):
            return resolved
    return None


def _matches_checksum(path: Path, checksum: str) -> bool:
    try:
        return sha256_file(path) == checksum
    except OSError:
        return False


def load_report(
    context: ApplicationContext, root: Path, project: Project, *, verify_hashes: bool = False
) -> ValidationReport | None:
    present, report = context.artifact_repository.stored_report(project)
    if present and report is None:
        return None

    artifacts = (
        report.artifacts if report is not None
        else context.artifact_repository.list_for_project(project.id)
    )
    resolved = []
    issues = []
    for item in artifacts:
        path = artifact_path(context, root, project, item)
        if path is None or (verify_hashes and not _matches_checksum(path, item.sha256)):
            issues.append(
                ValidationIssue(
                    code="artifact_unavailable",
                    message=f"{item.filename} est absent ou a changé depuis l’import.",
                    artifact=item.filename,
                )
            )
            continue
        resolved.append(item.model_copy(update={"local_path": path}))

    if report is None:
        if not resolved:
            return None
        report = validate_artifact_package(
            project.id,
            [item.local_path for item in resolved],
            expected_width=project.brief.target_width,
            expected_height=project.brief.target_height,
        )
    return report.model_copy(update={"artifacts": resolved, "issues": [*report.issues, *issues]})
