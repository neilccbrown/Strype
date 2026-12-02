import { test, expect } from "@playwright/test";
import { setupStrypeTest } from "../support/general";
import en from "../../../src/localisation/en/en_main.json";
import fr from "../../../src/localisation/fr/fr_main.json";

// The settings are saved in localStorage under this key (see AutoSaveKeyNames.settingsState).
const settingsStateKey = "StrypeSettingsState";

test.describe("Default project name", () => {
    test("is shown in English when the locale is English", async ({page, browserName}, testInfo) => {
        await setupStrypeTest(page, browserName, testInfo, {timeoutMs: 60000, skipPyodide: true});
        await expect(page.locator(".project-name")).toHaveText(en.defaultProjName);
    });

    test("is translated on a fresh project when the saved locale isn't English", async ({page, browserName}, testInfo) => {
        // Pretend the user previously chose French; this must be in place before the app loads:
        await page.addInitScript((key) => {
            window.localStorage.setItem(key, JSON.stringify({locale: "fr"}));
        }, settingsStateKey);
        await setupStrypeTest(page, browserName, testInfo, {timeoutMs: 60000, skipPyodide: true});

        expect(fr.defaultProjName).not.toEqual(en.defaultProjName);
        await expect(page.locator(".project-name")).toHaveText(fr.defaultProjName);
        await expect(page).toHaveTitle(`Strype - ${fr.defaultProjName}`);
    });
});
