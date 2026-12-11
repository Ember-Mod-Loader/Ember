# Moon Sweepers Nexus test build

This build adds the Moon Sweepers Nexus catalog, BepInEx setup, verified ZIP imports, and controls for installed mods. Thunderstore remains the source for the other supported games.

Use **Connect Nexus** in the catalog or **Settings → Nexus Mods** to enter your personal API key on your own device. Windows encrypts the saved key, and Disconnect removes it. Account checks return only your display name and download entitlement to the UI.

Each catalog card has a **Download** button. With one main ZIP file and requirements already installed, it starts the download flow. Packages with multiple files or unmet requirements open their file and requirements view first. Mod titles still open details, and installed packages keep their Installed button.

Premium accounts download directly. For free accounts, this beta opens the selected file in an isolated Nexus window, clicks the visible **Mod Manager Download → Slow download** controls, and waits through the free-download timer. Ember receives the approval inside that window, checks the connected account, downloads and verifies the archive, installs it and clears staging. This path does not change the Windows download handler.

Sign in to Nexus in that window once, using the same account connected to Ember. Your Nexus website session stays in a separate browser partition. Ember does not read passwords, insert API keys into the website, solve site challenges, or skip the timer. If Nexus asks for a site check, the window opens for you to complete it. **Show Nexus window** brings it back; **Use website instead** switches to the normal browser handoff if a page does not work in the beta.

The external browser fallback registers Nexus download links when no other handler exists. If another mod manager already handles them, Ember asks before changing that Windows default. This test build accepts Moon Sweepers links only. Portable builds can use the internal window without registering a handler; the external fallback needs an installed client or manual ZIP import. When an author disables mod manager downloads, use the ZIP import option instead. Keep Ember open while approving the file. Approvals expire, so start the download again if you leave the page for a long time.

The test app is named **Ember Nexus Test**. Its installation and app preferences are separate from Ember, and it does not install stable client updates. Moon Sweepers mod files are shared in the game's folder, so close the game and other mod managers before changing them.

## Try it

1. Open Ember Nexus Test and select **Moon Sweepers**.
2. Choose **Set up BepInEx → Install BepInEx**. Ember downloads and verifies the official 6.0.0-be.791 IL2CPP x64 build required by the patcher.
3. Connect your Nexus account, then choose **Get patcher → Download and install**. Free accounts use the beta's Nexus window. Sign in there once if asked, and complete any site check. Ember handles the ordinary free-download controls afterward.
4. Keep Ember open while the five-second timer runs. If the embedded page needs help, choose **Show Nexus window** or **Use website instead**. The website fallback may ask which app should handle Nexus links; review the prompt before changing another mod manager's default.
5. Browse for mods, install their listed requirements, and use the **Download** buttons. **Installed mods** contains controls to disable or remove each imported mod. To update one, open **Files** and download the new version.
6. Choose **Launch modded**. The first launch generates interop libraries and downloads Unity reference libraries, which can take longer than a normal start.

Ember verifies each imported archive against the selected Nexus file's checksum and game association. It tracks its own files and refuses to overwrite a separate mod manager's files. A failed transaction is rolled back or left with its recovery journal intact.

The setup supports BepInEx plugins and patchers in ZIP archives, including wrapped and rootless plugin layouts. Existing compatible MSML setups can also be launched, with an MSML import option for mods built for it. Mod archives containing installers, game replacements, other loaders, or non-ZIP formats still need the author's installation instructions. Catalog visibility does not mean every mod works with the same loader or game version.

## Nexus registration

Nexus requires developers of public applications to contact support with a testing build. This integration uses the documented public GraphQL API for browsing and the authenticated REST API for account validation and permitted downloads. Personal keys are accepted only by the local test app. The build does not bypass free-account download authorization, publish a shared key, or send keys to an Ember server.

Before a public release, contact **support@nexusmods.com** with:

- Application: **Ember** — an open-source Windows mod manager.
- Source: https://github.com/Ember-Mod-Loader/Ember
- Website: https://embermods.org/
- Scope: Moon Sweepers only; paginated catalog search, categories, current file metadata, requirements, checksum verification, local account connection, account-authorized downloads and website-approved NXM handoff.
- API identification: `Application-Name: Ember`, with the current build in `Application-Version`.
- A copy of the test installer and `public/art/ember-flame.png` for the app logo.
- A request to register Ember and enable the appropriate download/SSO integration. Direct downloads must follow Nexus account requirements.

No registration request has been sent by the app.

References: [Nexus API policy](https://help.nexusmods.com/article/114-api-acceptable-use-policy), [public GraphQL documentation](https://graphql.nexusmods.com/), [MoonSweepers patcher instructions](https://www.nexusmods.com/moonsweepers/mods/9).

Build locally with `npm run package:nexus-test` on the Nexus test branch.
