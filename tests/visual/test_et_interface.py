"""Revue Chromium du parcours Studio sur une instance locale isolée."""
from __future__ import annotations

import io
import json
import os
from pathlib import Path
from typing import TYPE_CHECKING

from PIL import Image, ImageDraw

if TYPE_CHECKING:
    from playwright.sync_api import Page

BASE_URL = os.environ.get("ET_TEST_BASE_URL", "http://127.0.0.1:8000")
OUT = Path(os.environ.get("ET_TEST_OUTPUT", "artifacts/et-visual"))
VIEWPORTS = [("desktop", 1440, 900), ("tablette", 768, 1024), ("mobile", 390, 844)]


def image_fixture() -> bytes:
    image = Image.new("RGB", (1080, 1350), "#171e35")
    drawing = ImageDraw.Draw(image)
    drawing.ellipse((230, 215, 845, 830), fill="#dd7464")
    drawing.polygon([(0, 1100), (460, 585), (1080, 1120), (1080, 1350), (0, 1350)], fill="#263859")
    drawing.polygon([(0, 1320), (880, 750), (1080, 960), (1080, 1350), (0, 1350)], fill="#33496a")
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def capture(page: Page, device: str, view: str) -> None:
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2"), view
    page.evaluate("window.scrollTo(0, 0)")
    page.screenshot(path=OUT / f"studio-{device}-{view}.png", full_page=True, animations="disabled")


def exercise_workflow(page: Page, device: str) -> None:
    from playwright.sync_api import expect

    response = page.goto(BASE_URL, wait_until="domcontentloaded")
    assert response and response.ok
    expect(page.get_by_text("Intégrations externes désactivées", exact=False)).to_be_visible()
    seal = page.locator(".et-seal-image")
    expect(seal).to_be_visible()
    expect(seal).to_have_js_property("complete", True)
    assert seal.evaluate("(image) => image.naturalWidth > 0")

    title = f"Paysage nocturne · {device}"
    page.get_by_role("button", name="Nouveau projet").click()
    page.get_by_label("Nom du projet", exact=False).fill(title)
    page.locator("textarea").first.fill("Une affiche Instagram avec un horizon nocturne.")
    expect(page.get_by_text("Brouillon enregistré", exact=True)).to_be_visible()
    capture(page, device, "brief")

    page.get_by_role("button", name="Préparer pour Studio Visuel").click()
    expect(page.locator(".prompt-preview")).to_contain_text("horizon nocturne")
    capture(page, device, "prompt")
    page.get_by_role("button", name="Résultat prêt", exact=False).click()
    page.locator('input[type="file"]').first.set_input_files([
        {"name": "horizon.png", "mimeType": "image/png", "buffer": image_fixture()},
        {"name": "manifest.json", "mimeType": "application/json", "buffer": b"{}"},
    ])
    expect(page.get_by_text("Contrôles automatiques conformes.", exact=True)).to_be_visible()
    expect(page.get_by_role("img", name="horizon.png")).to_be_visible()
    capture(page, device, "galerie")
    page.get_by_role("checkbox", name="Je valide ce résultat").press("Space")
    expect(page.get_by_role("heading", name="Export", exact=True)).to_be_visible()
    expect(page.get_by_role("button", name="Envoyer au webhook", exact=False)).to_be_disabled()
    capture(page, device, "export")

    page.reload()
    page.get_by_role("button", name="Validés", exact=True).click()
    page.get_by_role("searchbox", name="Rechercher un projet").fill(title)
    card = page.get_by_role("listitem").filter(has_text=title)
    expect(card).to_have_count(1)
    card.get_by_role("button", name="Voir le résultat").click()
    expect(page.get_by_role("heading", name="Export", exact=True)).to_be_visible()
    with page.expect_download() as downloaded:
        page.get_by_role("button", name="Exporter localement", exact=False).click()
    assert downloaded.value.suggested_filename.endswith(".zip")
    assert downloaded.value.path().read_bytes().startswith(b"PK")

    page.get_by_role("button", name="Projets", exact=True).click()
    capture(page, device, "projets")
    page.get_by_role("button", name="Administration", exact=True).click()
    expect(page.get_by_role("heading", name="Paramètres", exact=True)).to_be_visible()
    expect(page.get_by_role("button", name="Tester la connexion")).to_be_disabled()
    page.get_by_role("button", name="Choisir…").click()
    expect(page.get_by_role("dialog")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.get_by_role("dialog")).to_have_count(0)
    capture(page, device, "administration")


def main() -> None:
    from playwright.sync_api import sync_playwright

    OUT.mkdir(parents=True, exist_ok=True)
    reports = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            headless=True,
            executable_path=os.environ.get("ET_CHROMIUM_PATH"),
        )
        context = browser.new_context()
        assert context.request.get(f"{BASE_URL}/api/bootstrap").json()["settings"]["preview"]
        for title, collection in [
            ("Jardin après la pluie", "Carnets botaniques"),
            ("Vitraux de papier", "Atelier de matières"),
            ("Lumière sur le quai", "Études de lumière"),
        ]:
            project = context.request.post(f"{BASE_URL}/api/projects").json()
            brief = {**project["brief"], "title": title, "collection": collection}
            response = context.request.put(
                f"{BASE_URL}/api/projects/{project['id']}/brief",
                data={"brief": brief, "confirm_new_collection": True},
            )
            assert response.ok
        context.close()
        for name, width, height in VIEWPORTS:
            page = browser.new_page(viewport={"width": width, "height": height}, locale="fr-FR")
            errors: list[str] = []
            page.on("pageerror", lambda exc, current=errors: current.append(str(exc)))
            page.on(
                "console",
                lambda msg, current=errors: current.append(msg.text)
                if msg.type == "error" else None,
            )
            exercise_workflow(page, name)
            assert not errors, f"{name}: {errors}"
            reports.append({"device": name, "viewport": [width, height], "workflow": "OK"})
            page.close()
        browser.close()
    report = json.dumps(reports, indent=2, ensure_ascii=False) + "\n"
    (OUT / "report.json").write_text(report, encoding="utf-8")
    print(report)


if __name__ == "__main__":
    main()
