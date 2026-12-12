# Moon Sweepers and Nexus Mods

Ember browses the Moon Sweepers Nexus catalog, sets up BepInEx, verifies ZIP imports, and manages installed mods. Thunderstore remains the source for the other supported games.

Request your key for **Ember** in your Nexus account's API settings. Use **Connect Nexus** in the catalog or **Settings → Nexus Mods** to enter it on your own device. Windows encrypts the saved key, and Disconnect removes it. Account checks return only your display name and download entitlement to the UI.

Each catalog card has a **Download** button. With one main ZIP file and requirements already installed, it starts the download flow. Packages with multiple files or unmet requirements open their file and requirements view first. Mod titles still open details, and installed packages keep their Installed button.

Premium accounts download directly. For free accounts, Ember opens the selected file's Nexus approval page. Choose **Mod Manager Download → Slow download**, then allow your browser to open Ember. Ember receives the approval, checks the connected account, downloads and verifies the archive, installs it and clears staging. Keep Ember open while approving the file. Approvals expire, so start the download again if you leave the page for a long time.

Ember registers Nexus download links when no other handler exists. If another mod manager already handles them, Ember asks before changing that Windows default. Ember accepts Moon Sweepers links only. Portable builds use manual ZIP imports because their executable may be extracted to a temporary path. When an author disables mod manager downloads, use the ZIP import option instead.

Moon Sweepers mod files are managed in the game's folder, so close the game and other mod managers before changing them. They are separate from Ember's Thunderstore profiles and are not included in profile share codes.

## Try it

1. Open Ember and select **Moon Sweepers**.
2. Choose **Set up BepInEx → Install BepInEx**. Ember downloads and verifies the official 6.0.0-be.791 IL2CPP x64 build required by the patcher.
3. Connect your Nexus account, then choose **Get patcher → Download and install**. Free accounts approve the download on Nexus before it returns to Ember.
4. If Windows asks which app should handle Nexus links, choose Ember. When another mod manager is already registered, review Ember's prompt before changing that default.
5. Browse for mods, install their listed requirements, and use the **Download** buttons. **Installed mods** contains controls to disable or remove each imported mod. To update one, open **Files** and download the new version.
6. Choose **Launch modded**. The first launch generates interop libraries and downloads Unity reference libraries, which can take longer than a normal start.

Ember verifies each imported archive against the selected Nexus file's checksum and game association. It tracks its own files and refuses to overwrite a separate mod manager's files. A failed transaction is rolled back or left with its recovery journal intact.

The setup supports BepInEx plugins and patchers in ZIP archives, including wrapped and rootless plugin layouts. Existing compatible MSML setups can also be launched, with an MSML import option for mods built for it. Mod archives containing installers, game replacements, other loaders, or non-ZIP formats still need the author's installation instructions. Catalog visibility does not mean every mod works with the same loader or game version.

## Nexus integration

Ember is registered with Nexus Mods. Each user connects with their own registered-application key for Ember. Account connection currently uses manual key entry.

This integration uses the documented public GraphQL API for browsing and the authenticated REST API for account validation and permitted downloads. Ember does not bypass free-account download authorization, publish a shared key, or send keys to an Ember server.

References: [Nexus API policy](https://help.nexusmods.com/article/114-api-acceptable-use-policy), [public GraphQL documentation](https://graphql.nexusmods.com/), [MoonSweepers patcher instructions](https://www.nexusmods.com/moonsweepers/mods/9).

Build the normal installer with `npm run package`. For private development, the separate **Ember Nexus Test** app is available through `npm run package:nexus-test`; it accepts a developer's personal key, keeps its own app preferences, and is updated manually. Personal keys are for personal use and private testing under the Nexus API policy.
