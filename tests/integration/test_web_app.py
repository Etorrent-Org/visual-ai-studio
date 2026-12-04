from __future__ import annotations

import io
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from visual_ai_studio.web_app import create_app


def _client(tmp_path: Path) -> TestClient:
    return TestClient(create_app(data_root=tmp_path, web_dist=tmp_path / "missing-web"))


def _new_project(client: TestClient) -> dict[str, object]:
    response = client.post("/api/projects", json={})
    assert response.status_code == 200
    return response.json()


def _instagram_png() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (1080, 1350), (25, 30, 48)).save(buffer, format="PNG")
    return buffer.getvalue()


def test_web_flow_keeps_prompt_and_multi_image_contract(tmp_path: Path) -> None:
    client = _client(tmp_path)
    project = _new_project(client)
    project_id = str(project["id"])

    brief = dict(project["brief"])
    brief.update(
        {
            "title": "Série Instagram",
            "raw_idea": "Un atelier visuel nocturne très graphique.",
            "post_image_count": 3,
            "mode": "instagram",
            "target_width": 1080,
            "target_height": 1350,
            "aspect_ratio": "4:5",
        }
    )

    saved = client.put(
        f"/api/projects/{project_id}/brief",
        json={"brief": brief, "confirm_new_collection": False},
    )
    assert saved.status_code == 200
    assert saved.json()["project"]["brief"]["post_image_count"] == 3

    prepared = client.post(
        f"/api/projects/{project_id}/prompt",
        json={"brief": brief, "confirm_new_collection": False},
    )
    assert prepared.status_code == 200
    payload = prepared.json()
    assert payload["version"] == 1
    assert "Nombre de visuels principaux : 3" in payload["prompt_text"]
    assert "1080 x 1350 px" in payload["prompt_text"]
    assert "Instagram" in payload["prompt_text"]


def test_web_import_validation_approval_and_local_export(tmp_path: Path) -> None:
    client = _client(tmp_path)
    project = _new_project(client)
    project_id = str(project["id"])

    brief = dict(project["brief"])
    brief.update(
        {
            "title": "Export web",
            "raw_idea": "Une scène graphique.",
            "target_width": 1080,
            "target_height": 1350,
            "aspect_ratio": "4:5",
        }
    )
    prepared = client.post(
        f"/api/projects/{project_id}/prompt",
        json={"brief": brief, "confirm_new_collection": False},
    )
    assert prepared.status_code == 200

    imported = client.post(
        f"/api/projects/{project_id}/artifacts",
        files={"files": ("image.png", _instagram_png(), "image/png")},
    )
    assert imported.status_code == 200
    report = imported.json()
    assert report["automatic_checks_passed"] is True
    assert len(report["artifacts"]) == 1
    assert report["artifacts"][0]["artifact_type"] == "image"

    approved = client.post(
        f"/api/projects/{project_id}/approve",
        json={"approved": True},
    )
    assert approved.status_code == 200
    assert approved.json()["ready"] is True
    assert approved.json()["project"]["status"] == "Validé"

    exported = client.post(
        f"/api/projects/{project_id}/export",
        json={"approved": True},
    )
    assert exported.status_code == 200
    assert exported.headers["content-type"] == "application/zip"

    with zipfile.ZipFile(io.BytesIO(exported.content)) as archive:
        names = archive.namelist()
        assert any(name.endswith("/image.png") for name in names)
        assert any(name.endswith("/project.json") for name in names)


def test_web_storage_picker_stays_inside_docker_volume(tmp_path: Path) -> None:
    (tmp_path / "projects").mkdir(exist_ok=True)
    (tmp_path / "alternative").mkdir()
    client = _client(tmp_path)

    root = client.get("/api/storage/directories")
    assert root.status_code == 200
    children = {item["name"] for item in root.json()["children"]}
    assert "projects" in children
    assert "alternative" in children

    saved = client.put(
        "/api/settings",
        json={"projects_dir": str(tmp_path / "alternative")},
    )
    assert saved.status_code == 200
    assert Path(saved.json()["projects_dir"]).name == "alternative"

    outside = client.put(
        "/api/settings",
        json={"projects_dir": str(tmp_path.parent)},
    )
    assert outside.status_code == 400


def test_result_is_versioned_across_restart_and_new_brief(tmp_path: Path) -> None:
    client = _client(tmp_path)
    project = _new_project(client)
    prefix = f"/api/projects/{project['id']}"
    brief = dict(project["brief"])
    brief.update(title="Version initiale", raw_idea="Un paysage nocturne")
    assert client.post(f"{prefix}/prompt", json={"brief": brief}).status_code == 200
    files = [
        ("files", ("image.png", _instagram_png(), "image/png")),
        ("files", ("message.md", b"", "text/markdown")),
        ("files", ("notes.pdf", b"hors catalogue", "application/pdf")),
    ]
    first = client.post(f"{prefix}/artifacts", files=files).json()
    assert {issue["code"] for issue in first["issues"]} >= {
        "empty_or_unreadable", "unknown_file",
    }
    preview = first["artifacts"][0]["preview_url"]
    assert client.get(preview).content == _instagram_png()

    restarted = _client(tmp_path)
    assert restarted.get(f"{prefix}/validation").json() == first

    brief["raw_idea"] = "La même scène au lever du jour"
    saved = restarted.put(f"{prefix}/brief", json={"brief": brief}).json()
    assert saved["project"]["version"] == 2
    assert restarted.get(f"{prefix}/validation").json()["artifacts"] == []
    assert restarted.get(preview).status_code == 404
    response = restarted.post(f"{prefix}/export", json={"approved": True})
    assert response.status_code == 400
    assert any(tmp_path.glob("projects/*/v1/artifacts/import-*/image.png"))


def test_rejected_second_import_preserves_existing_result(tmp_path: Path) -> None:
    client = _client(tmp_path)
    prefix = f"/api/projects/{_new_project(client)['id']}"
    image = ("files", ("image.png", _instagram_png(), "image/png"))
    first = client.post(f"{prefix}/artifacts", files=[image]).json()
    assert first["automatic_checks_passed"]

    response = client.post(f"{prefix}/artifacts", files=[image, image])
    assert response.status_code == 400
    assert client.get(f"{prefix}/validation").json() == first

    assert client.post(f"{prefix}/approve", json={"approved": True}).json()["ready"]
    assert _client(tmp_path).get(f"{prefix}/validation").json()["ready"]
    stored = next(tmp_path.glob("projects/*/v1/artifacts/import-*/image.png"))
    stored.write_bytes(b"changed after import")
    assert client.post(f"{prefix}/export", json={"approved": True}).status_code == 400


def test_legacy_flat_artifact_remains_available(tmp_path: Path) -> None:
    from uuid import UUID

    from visual_ai_studio.domain.models import Artifact
    from visual_ai_studio.domain.statuses import ArtifactType
    from visual_ai_studio.domain.validators import sha256_file
    from visual_ai_studio.infrastructure.database import ArtifactRow

    client = _client(tmp_path)
    project = _new_project(client)
    project_id = UUID(str(project["id"]))
    storage = tmp_path / "projects" / str(project_id) / "v1" / "artifacts"
    storage.mkdir(parents=True)
    file = storage / "image.png"
    file.write_bytes(_instagram_png())
    artifact = Artifact(
        project_id=project_id, local_path=file, filename=file.name,
        artifact_type=ArtifactType.IMAGE, sha256=sha256_file(file),
    )
    with client.app.state.context.database.session() as session:
        session.add(ArtifactRow(
            id=str(artifact.id), project_id=str(project_id), filename=file.name,
            artifact_type=artifact.artifact_type, sha256=artifact.sha256,
            local_path=f"C:\\Old projects\\{project_id}\\v1\\artifacts\\image.png",
            validation_status="valid",
        ))
    report = client.get(f"/api/projects/{project_id}/validation").json()
    assert report["automatic_checks_passed"]
    assert client.get(report["artifacts"][0]["preview_url"]).content == _instagram_png()


def test_preview_blocks_external_integrations(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("VISUAL_AI_PREVIEW", "1")
    monkeypatch.setenv("VISUAL_AI_WEBHOOK_URL", "https://example.test/webhook")
    client = _client(tmp_path)
    settings = client.get("/api/bootstrap").json()["settings"]
    assert settings["preview"] and not settings["webhook_configured"]

    prefix = f"/api/projects/{_new_project(client)['id']}"
    assert client.put("/api/settings", json={}).status_code == 403
    assert client.post("/api/settings/test-webhook").status_code == 403
    assert client.post(f"{prefix}/submit", json={"approved": True}).status_code == 403
    assert client.get("/api/not-real").status_code == 404


def test_archived_project_can_be_restored_with_its_result(tmp_path: Path) -> None:
    client = _client(tmp_path)
    prefix = f"/api/projects/{_new_project(client)['id']}"
    image = {"files": ("image.png", _instagram_png(), "image/png")}
    first = client.post(f"{prefix}/artifacts", files=image).json()
    assert client.post(f"{prefix}/archive").json()["status"] == "Archivé"
    assert client.post(f"{prefix}/artifacts", files=image).status_code == 409
    restored = client.post(f"{prefix}/restore").json()
    assert restored["status"] == "Brief"
    assert restored["archived_at"] is None
    assert client.get(f"{prefix}/validation").json() == first


def test_life_editor_url_requires_an_explicit_configuration(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.delenv("VISUAL_AI_LIFE_EDITOR_URL", raising=False)
    assert _client(tmp_path).get("/api/bootstrap").json()["settings"]["life_editor_url"] == ""

    monkeypatch.setenv("VISUAL_AI_LIFE_EDITOR_URL", "https://editor.example.test/")
    assert _client(tmp_path).get("/api/bootstrap").json()["settings"]["life_editor_url"] == (
        "https://editor.example.test/"
    )

    monkeypatch.setenv("VISUAL_AI_PREVIEW", "1")
    assert _client(tmp_path).get("/api/bootstrap").json()["settings"]["life_editor_url"] == ""
