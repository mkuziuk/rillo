**Rillo 1.15.0** lets you [keep a Codex graph on a canvas](https://github.com/mkuziuk/rillo/blob/main/docs/canvas-visual.webp) alongside your handwriting. Choose **Add to canvas** under the graph, then **Interact** to try its controls. Choose **Done** to draw again. Each session starts with the original values. The graph still works after you delete the chat.

- **Reader sidebars** match the book’s paper and [share one panel in narrow windows](https://github.com/mkuziuk/rillo/blob/main/docs/reader-panels.webp). Drag either divider to resize. In Navigation, choose **Sidebar layout** to save a layout for the book. Turn off **Aa → Match book** to use the app theme for panels and chat.
- **Edit a note with Codex** without attaching it first. With **Full access** on, try “Add both solutions to my Lecture 3 note on page 25.” Codex can update the Markdown or individual canvas objects while keeping your handwriting editable. If several notes match, reply with the label Codex offers, such as `@note2`.
- **Avoid spoilers** checks where a note’s text and drawings came from. If you paste a solution from page 50 into an earlier note, Rillo leaves that note out of automatic lookups until you reach page 50 or remove the solution. Rillo also rechecks chat history, quotes and the chapter outline after text reflows or you undo a book edit.
- **Settings → Note window** now applies to Edit, Read and Canvas, including notes with drawings. [See how the same note fits in Read and Canvas](https://github.com/mkuziuk/rillo/blob/main/docs/note-views.webp)

**Upgrading from 1.11.4 or earlier on a Mac with Library Sync?** Save your recovery key from **Settings → Manage Sync → Show Recovery Key** first. After updating, reconnect to the same folder or account with that key or approval from a trusted computer. Choose your preferred schedule again.

**Full access starts off for each book.** Enabling it lets Codex run commands, use the network and read, change or delete files. Only use it with material you trust. [How access works](https://github.com/mkuziuk/rillo/blob/main/docs/guide.md#what-gets-shared)

**Mac releases require Apple silicon.** For a [local build](https://github.com/mkuziuk/rillo/blob/main/docs/install.md#build-on-your-mac), you need Apple’s Command Line Tools.

**Ask Codex needs [Codex CLI](https://developers.openai.com/codex/cli/).** Install it and run `codex` once to sign in. Books, notes and highlights work without it.

| System | Intel or AMD (x64) | Arm64 |
| --- | --- | --- |
| Windows | [Setup](https://github.com/mkuziuk/rillo/releases/latest/download/Rillo-Windows-x64-Setup.exe) · [ZIP](https://github.com/mkuziuk/rillo/releases/latest/download/Rillo-Windows-x64.zip) | [Setup](https://github.com/mkuziuk/rillo/releases/latest/download/Rillo-Windows-arm64-Setup.exe) · [ZIP](https://github.com/mkuziuk/rillo/releases/latest/download/Rillo-Windows-arm64.zip) |
| Linux | [DEB](https://github.com/mkuziuk/rillo/releases/latest/download/Rillo-Linux-x64.deb) · [tar.gz](https://github.com/mkuziuk/rillo/releases/latest/download/Rillo-Linux-x64.tar.gz) | [DEB](https://github.com/mkuziuk/rillo/releases/latest/download/Rillo-Linux-arm64.deb) · [tar.gz](https://github.com/mkuziuk/rillo/releases/latest/download/Rillo-Linux-arm64.tar.gz) |

- **Mac** — Open Rillo in Applications. If you use the [Apple silicon DMG](https://github.com/mkuziuk/rillo/releases/latest/download/Rillo-macOS-arm64.dmg), macOS may block the unnotarized download.
- **Windows** — Run Setup or follow the [portable ZIP instructions](https://github.com/mkuziuk/rillo/blob/main/docs/install.md#windows).
- **Linux** — Prefer the DEB on Debian and Ubuntu. For other desktops, see [archive installation](https://github.com/mkuziuk/rillo/blob/main/docs/install.md#linux).

Windows builds are unsigned. [Verify your file](https://github.com/mkuziuk/rillo/blob/main/docs/install.md#verify-a-download) before opening it.

[SHA-256 checksums](https://github.com/mkuziuk/rillo/releases/latest/download/SHA256SUMS) · [Reading guide](https://github.com/mkuziuk/rillo/blob/main/docs/guide.md) · [Report a problem](https://github.com/mkuziuk/rillo/issues)
