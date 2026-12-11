# Moon Sweepers Nexus test build

This build adds the Moon Sweepers Nexus catalog, BepInEx setup, verified ZIP imports, and controls for installed mods. Thunderstore remains the source for the other supported games.

The second test build adds **Connect Nexus** in the catalog and **Settings → Nexus Mods**. Enter your personal API key there, on your own device. Windows encrypts the saved key, and Disconnect removes it. Account checks return only your display name and download entitlement to the UI.

The third test build puts a **Download** button on each catalog card. With one main ZIP file and requirements already installed, it starts the in-app download directly. Packages with multiple files or unmet requirements open the file and requirements view first. Mod titles still open details, and installed packages keep their Installed button.

Connected Premium accounts get a **Download and install** button on supported ZIP files. Ember downloads the selected archive, verifies it with Nexus, installs it and clears the temporary download. Free accounts still use the website download and archive import flow, except for mods Nexus explicitly allows to download directly. A personal API key does not upgrade an account's download permissions.

The test app is named **Ember Nexus Test**. Its installation and app preferences are separate from Ember, and it does not install stable client updates. Moon Sweepers mod files are shared in the game's folder, so close the game and other mod managers before changing them.

## Try it

1. Open Ember Nexus Test and select **Moon Sweepers**.
2. Choose **Set up BepInEx → Install BepInEx**. Ember downloads and verifies the official 6.0.0-be.791 IL2CPP x64 build required by the patcher.
3. Choose **Get patcher → Download on Nexus**. Download the current MoonSweepers BepInEx Patcher ZIP using the site's Manual download option.
4. Return to its file page in Ember and choose **Import archive**. Select the original downloaded ZIP.
5. Browse for mods, install their listed requirements, and import their ZIPs the same way. **Installed mods** contains controls to disable or remove each imported mod. To update one, open **Files** and import the new version.
6. Choose **Launch modded**. The first launch generates interop libraries and downloads Unity reference libraries, which can take longer than a normal start.

Ember verifies each imported archive against the selected Nexus file's checksum and game association. It tracks its own files and refuses to overwrite a separate mod manager's files. A failed transaction is rolled back or left with its recovery journal intact.

The setup supports BepInEx plugins and patchers in ZIP archives, including wrapped and rootless plugin layouts. Existing compatible MSML setups can also be launched, with an MSML import option for mods built for it. Mod archives containing installers, game replacements, other loaders, or non-ZIP formats still need the author's installation instructions. Catalog visibility does not mean every mod works with the same loader or game version.

## Nexus registration

Nexus requires developers of public applications to contact support with a testing build. This integration uses the documented public GraphQL API for browsing and the authenticated REST API for account validation and permitted downloads. Personal keys are accepted only by the local test app. The build does not bypass free-account download authorization, publish a shared key, or send keys to an Ember server.

Before a public release, contact **support@nexusmods.com** with:

- Application: **Ember** — an open-source Windows mod manager.
- Source: https://github.com/Ember-Mod-Loader/Ember
- Website: https://embermods.org/
- Scope: Moon Sweepers only; paginated catalog search, categories, current file metadata, requirements, checksum verification, local account connection and account-authorized downloads.
- API identification: `Application-Name: Ember`, with the current build in `Application-Version`.
- A copy of the test installer and `public/art/ember-flame.png` for the app logo.
- A request to register Ember and enable the appropriate download/SSO integration. Direct downloads must follow Nexus account requirements.

No registration request has been sent by the app.

References: [Nexus API policy](https://help.nexusmods.com/article/114-api-acceptable-use-policy), [public GraphQL documentation](https://graphql.nexusmods.com/), [MoonSweepers patcher instructions](https://www.nexusmods.com/moonsweepers/mods/9).

Build locally with `npm run package:nexus-test` on the Nexus test branch.
