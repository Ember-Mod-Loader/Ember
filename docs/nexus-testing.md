# Moon Sweepers Nexus test build

This build adds the Moon Sweepers Nexus catalog, BepInEx setup, verified ZIP imports, and controls for installed mods. Thunderstore remains the source for the other supported games.

Use **Connect Nexus** in the catalog or **Settings → Nexus Mods** to enter your personal API key on your own device. Windows encrypts the saved key, and Disconnect removes it. Account checks return only your display name and download entitlement to the UI.

Each catalog card has a **Download** button. With one main ZIP file and requirements already installed, it starts the download flow. Packages with multiple files or unmet requirements open their file and requirements view first. Mod titles still open details, and installed packages keep their Installed button.

Premium accounts download directly. For free accounts, Ember opens the selected file's Nexus approval page. Choose **Mod Manager Download → Slow download**, then allow your browser to open Ember. Ember receives the approval, checks the connected account, downloads and verifies the archive, installs it and clears staging. Keep Ember open while approving the file. Approvals expire, so start the download again if you leave the page for a long time.

Ember registers Nexus download links when no other handler exists. If another mod manager already handles them, Ember asks before changing that Windows default. This test build accepts Moon Sweepers links only. Portable builds use manual ZIP imports because their executable may be extracted to a temporary path. When an author disables mod manager downloads, use the ZIP import option instead.

The test app is named **Ember Nexus Test**. Its installation and app preferences are separate from Ember, and it does not install stable client updates. Moon Sweepers mod files are shared in the game's folder, so close the game and other mod managers before changing them.

## Try it

1. Open Ember Nexus Test and select **Moon Sweepers**.
2. Choose **Set up BepInEx → Install BepInEx**. Ember downloads and verifies the official 6.0.0-be.791 IL2CPP x64 build required by the patcher.
3. Connect your Nexus account, then choose **Get patcher → Download and install**. Free accounts approve the download on Nexus before it returns to Ember.
4. If Windows asks which app should handle Nexus links, choose Ember. When another mod manager is already registered, review Ember's prompt before changing that default.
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
