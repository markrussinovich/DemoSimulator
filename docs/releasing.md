[Home](../README.md) · [User guide](user-guide.md) · [Building and testing](building.md) · **Signed releases**

# Signed releases

The [Release workflow](../.github/workflows/release.yml) builds, tests, signs, and publishes three downloads under one version: portable Windows x64 and ARM64 ZIPs and a universal macOS app ZIP. None of them is an installer. The workflow publishes only after both platforms pass. If signing or notarization configuration is missing, the release fails rather than shipping unsigned builds or only one platform.

## When releases run

- A push to `main` triggers a release, unless it changes only `**.md`, `docs/**`, `insights/**`, or `LICENSE`. Repeat runs for an already-released commit are skipped.
- Versioning follows [SemanticStart](https://github.com/markrussinovich/SemanticStart). `package.json` sets the major.minor line and the minimum patch, and the workflow picks the next patch above the highest existing tag on that line. To start a new line, change the package version.
- To request a version or rehearse a draft, run it manually:

  ```sh
  gh workflow run release.yml -f version=1.2.0 -f draft=true
  ```

  Leave `version` blank to pick the next patch automatically.

**Drafts.** Inspect the draft's Actions results and downloads before you publish. A later run for the same version uploads into the existing release and leaves it as a draft. So either publish the verified draft, or delete it before running the public release. A draft has no tag until it's published.

## WinGet updates

The [Update WinGet workflow](../.github/workflows/winget.yml) submits new versions of `MarkRussinovich.DemoSimulator` to `microsoft/winget-pkgs`. It runs after release publishing, when a draft is published manually, or on demand:

```sh
gh workflow run winget.yml -f tag=v1.1.14
```

One-time setup:

1. Get the first package version merged into `microsoft/winget-pkgs`. Updates use its manifests as their template; setting a token before that first merge will make the WinGet job fail.
2. Keep a fork at `markrussinovich/winget-pkgs`.
3. Create a dedicated **classic** GitHub personal access token with `public_repo` and `workflow` scopes. The latter lets the updater sync upstream workflow changes into the fork. The token must belong to the fork's owner.
4. Add it as the **repository secret** `WINGET_TOKEN` in DemoSimulator. Never put it in a workflow file or commit it. The CLI can prompt for it securely:

   ```sh
   gh secret set WINGET_TOKEN --repo markrussinovich/DemoSimulator
   ```

Without the secret, updates are skipped with a notice. Drafts and prereleases are never submitted. The updater selects only the Windows x64 and ARM64 ZIPs, preserving the portable-app packaging from the accepted manifest. Already-published versions are skipped. A failed submission does not remove the GitHub release; fix the problem and rerun **Update WinGet** for that tag.

Submissions create upstream pull requests; they do not bypass WinGet review or guarantee immediate availability. Homebrew submission and automation are deferred.

## What the pipeline verifies

| Platform | Signing | Checks before publishing |
| --- | --- | --- |
| Windows | Azure Artifact Signing over GitHub OIDC, using the `release` environment | Signature and timestamp on each executable |
| macOS | Developer ID Application certificate, hardened runtime, and notarization with an App Store Connect team API key | Signature, timestamp, both CPU architectures, a stapled ticket, and Gatekeeper acceptance |

The app and its helpers keep the Electron and PowerPoint entitlements in `scripts/entitlements.mac.plist`. Signing happens before the ZIPs and their SHA256 checksums are created. The macOS ZIP is built with `ditto`, which preserves the bundle, permissions, and symlinks. The publish job checks every download against its checksum.

The packaged regression tests run on both platforms. Some tests are skipped on hosted macOS runners; see [CI coverage](building.md#tests).

## Windows signing setup

In the repository's **Settings > Environments > release**, configure:

- **Secrets:** `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`. These identify an identity with a federated credential for this repository's `release` environment.
- **Variables:**
  - `AZURE_SIGNING_ENDPOINT`
  - `AZURE_SIGNING_ACCOUNT`
  - `AZURE_CERTIFICATE_PROFILE`

## One-time Apple signing setup

An Apple Developer Program membership isn't a signing identity by itself. You need to create these credentials:

1. **Certificate.**
   - In **Keychain Access > Certificate Assistant > Request a Certificate from a Certificate Authority**, save a CSR to disk.
   - As the account holder, open [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/certificates/list) and create a **Developer ID Application** certificate from that CSR. Don't choose Apple Development, Mac App Distribution, or Developer ID Installer.
   - Download the `.cer` and import it into the keychain on the same Mac.
2. **`.p12` export.**
   - In Keychain Access, open **My Certificates** and confirm the identity expands to show its private key.
   - Export the identity and its key together as a password-protected `.p12`. A `.cer` alone isn't enough.
   - Keep an encrypted backup outside the repository.
3. **API key.**
   - In [App Store Connect > Users and Access > Integrations > App Store Connect API](https://appstoreconnect.apple.com/access/integrations/api), create a **Team Key** (not an individual key) with **App Manager** access.
   - Record its **Key ID** and **Issuer ID**.
   - Download the `.p8` file. Apple allows this download only once.
4. **Team ID.** Find the 10-character Team ID under [membership details](https://developer.apple.com/account). The certificate and the API key must belong to this team.
5. **GitHub.** Add the following to **Settings > Environments > release**. Restrict deployments to `main`.

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `MACOS_CERTIFICATE_P12` | Base64 encoding of the `.p12` |
| Secret | `MACOS_CERTIFICATE_PASSWORD` | Password for the `.p12` |
| Secret | `APPLE_API_KEY_P8` | Raw `.p8` contents, including the PEM headers and newlines. Don't base64-encode this one. |
| Secret | `APPLE_API_KEY_ID` | The team key's Key ID |
| Secret | `APPLE_API_ISSUER` | The Issuer ID (a UUID) |
| Variable | `APPLE_TEAM_ID` | The Team ID that matches the certificate |

Copy the encoded certificate straight to the clipboard rather than printing it, and paste it only into the secret field:

```sh
base64 -i "/path/to/DeveloperID.p12" | pbcopy
```

**Keep key material out of the repo.** Never put private keys or passwords in issues, chat, logs, or source files. Git ignores certificate and key exports, but that's only a safeguard, so keep them outside the checkout.

**During a run,** the workflow imports the certificate into a temporary keychain and writes the `.p8` to an owner-only file, then removes both. Any of these blocks publishing:

- signing errors
- notarization rejection
- a missing ticket
- a mismatched Team ID

**If `security find-identity -v -p codesigning` doesn't list the identity,** install Apple's [Developer ID G2 intermediate certificate](https://www.apple.com/certificateauthority/DeveloperIDG2CA.cer) into the same keychain. Leave trust settings at **Use System Defaults**, not **Always Trust**.

## Verify a macOS download

On a Mac with the Xcode command-line tools, run this from a checkout:

```sh
APPLE_TEAM_ID=YOURTEAMID \
node scripts/verify-macos-release.cjs "/Applications/Demo Simulator.app"
```

The script rejects any of these:

- ad-hoc signatures
- missing timestamps
- non-universal executables
- invalid notarization tickets
- Gatekeeper failures

It doesn't modify the app.

Apple references:
- [CSR creation](https://developer.apple.com/help/account/certificates/create-a-certificate-signing-request/)
- [Developer ID certificates](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/)
- [Notarization](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow)

---

[Home](../README.md) · [User guide](user-guide.md) · [Building and testing](building.md) · **Signed releases**
