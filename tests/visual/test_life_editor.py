"""Recette Chromium avec une instance locale de Life Editor."""
from __future__ import annotations

import os


def main() -> None:
    from playwright.sync_api import expect, sync_playwright

    studio_url = os.environ.get("ET_TEST_BASE_URL", "http://127.0.0.1:13110")
    initial = "Préparer un visuel de paysage avec une lumière douce."
    revised = "Préparer un visuel de montagne au crépuscule."
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get("ET_CHROMIUM_PATH"))
        page = browser.new_page(viewport={"width": 390, "height": 844})
        page.goto(studio_url)
        page.get_by_role("button", name="Nouveau projet").click()
        idea = page.get_by_role("textbox", name="Idée / demande", exact=False)
        idea.fill(initial)
        opener = page.get_by_role("button", name="Modifier dans Life Editor")
        opener.click()

        dialog = page.get_by_role("dialog", name="Life Editor")
        frame = dialog.frame_locator("iframe")
        editor = frame.locator('[contenteditable="true"]')
        expect(editor).to_have_text(initial)
        editor.fill("Modification abandonnée")
        dialog.get_by_role("button", name="Fermer Life Editor").click()
        expect(idea).to_have_value(initial)

        opener.click()
        expect(editor).to_have_text(initial)
        # Un message forgé par la fenêtre hôte n'est pas un retour de l'éditeur.
        page.evaluate("""
            () => {
                const iframe = document.querySelector('.life-editor-frame')
                const id = new URL(iframe.src).searchParams.get('documentId')
                window.postMessage({
                    type: 'life-editor:action', action: 'apply', documentId: id,
                    document: {schema: 'life-editor/1', documentId: id, markdown: 'Intrus'}
                }, window.location.origin)
            }
        """)
        expect(dialog).to_be_visible()
        editor.fill(revised)
        editor.press("Control+a")
        frame.get_by_role("button", name="bold", exact=True).click()
        frame.get_by_role("button", name="Appliquer", exact=True).click()
        expect(idea).to_have_value(f"**{revised}**")

        page.get_by_role("button", name="Préparer pour Studio Visuel").click()
        expect(page.locator(".prompt-preview")).to_contain_text(revised)
        browser.close()
    print("Life Editor : import, fermeture sans appliquer, contrôle de provenance et prompt OK.")


if __name__ == "__main__":
    main()
