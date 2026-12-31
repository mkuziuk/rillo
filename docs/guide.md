# Rillo reading guide

Open the in-app guide with **⌘/**. On Windows and Linux, read **⌘** as **Ctrl**, **⇧** as **Shift** and **Return** as **Enter**.

1. **Add books.** Drop files or folders onto the [shelf](library.png), choose **Add books** or use **Open With → Rillo**. Rillo keeps a local copy. **Stop** keeps completed imports. For ten complete classics, choose **Settings → Starter books → Add**.
2. **Arrange the shelf.** [Drag covers onto folders](library.webp), **Favorites** or **New folder**. Drop on **All books** to remove a folder assignment. Hold **⌘** or **Shift** to select several. **Sort books → Manual order** restores your arrangement. Right-click a cover to edit details, save a copy or mark it finished.
3. **Open a book.** Click a cover. Turn pages with the arrows or outer margins. Click the [chapter title or page count](reading-footer.png) to [preview a destination](#preview-a-page). In a [narrow pane](reading-footer-codex.png), Rillo shortens long titles to keep the page count visible. Press **⇧⌘T** for [Contents, Bookmarks and Notes](#arrange-the-sidebars).
4. **Adjust the view.** **Settings → App scale** changes the whole interface from 80% to 150% on this computer. Open [**Aa**](settings.png) for page layout, paper, brightness and typography. Enable **Customize for this book** first to keep its settings separate. Turn off **Show chapter title** for page numbers alone.
5. **Find a passage.** Press **⌘F** or **/**. Select words or right-click a paragraph to highlight, annotate or ask Codex. Click a highlight to edit it. Use the return arrow after following a link, search result or citation.

## Arrange the sidebars

With **Automatic**, Navigation and Codex open [on opposite sides of the page](reader-panels.png). Narrow the window and they [share a sidebar on the right](reader-sidebar.png). Switch between **Navigation** and **Codex** at the top without moving the page or losing your draft.

To keep a layout for this book, open **Sidebar layout** at the top of Navigation and choose **One sidebar** or **Two sidebars**. Choose **Automatic** to follow the window again. If there’s too little room for two sidebars, Navigation opens over the page.

[Drag either divider](reader-panels.webp) to resize. Double-click to reset. With a divider focused, use **←** and **→** to resize or **Home** and **End** to choose the smallest and largest widths. The right sidebar can fill the window. Rillo remembers the navigation and shared widths for each book. The separate Codex width applies across books.

[**Aa → Match book**](match-book.webp) is on by default. It tints the frame and both panels to match the paper. Turn it off to use **Settings → App appearance** for the panels and chat graphs, for example [a light chat with Night paper](chat-appearance.png). **Tint document pages** controls the PDF pages and thumbnails separately. [Textbook and license](credits.md#readme-demos)

## Preview a page

Press **⌘G** or click the page number. Type a destination, drag the slider or use its arrow keys. You’ll see [one page thumbnail](skim-pdf.webp) for a fixed layout or [the opening lines](skim-epub.webp) for a reflowable book. For a printed PDF number such as `iv`, choose **Page labels**.

Press **Esc** to stay where you are. Choose **Go** or press **Return** to jump. The return arrow takes you back to your passage. [Demo credits](credits.md#page-previews)

## Zoom in on an illustration

Double-click an illustration or choose **Zoom** after a single click. Scroll or press **+** and **−** to zoom. Drag or use the arrow keys to pan. Press **0** to fit and **Esc** to return. **Ask about detail** attaches only the visible area.

**For PDFs and other fixed-layout books**, click **Fit**, **Width** or the percentage at the bottom right and choose [**Custom zoom…**](custom-zoom.webp). Type a whole percentage from 50% to 400% or drag the slider. Use ↑ and ↓ to adjust by one percentage point. Press **Return** to apply or **Esc** to cancel. Enter 100% to return to **Fit page**.

In **Single page** and **Two pages**, swipe sideways to turn pages. If the page extends beyond the window, pan to the edge first, then swipe again. In **Scroll**, sideways gestures only pan. Scroll vertically to keep reading.

In a narrow window, choose **Fit width** and turn on **Trim margins** in the [zoom menu](trim-margins-menu.png). Rillo remembers the setting for each PDF. It keeps the full page when the borders are unclear. Turn trimming off to see the original margins. The PDF stays unchanged.

[Original margins](trim-margins-off.png) · [Trimmed margins](trim-margins-on.png) · [Textbook and license](credits.md#readme-demos)

To read the same column across pages, position the page and click **Lock horizontal position** beside zoom. You can still scroll vertically or turn pages with the arrows. Click the lock again to pan. Rillo saves the lock and zoom with the book.

## Markdown notes and formulas

Press **⌘N** for a page note or select text and choose **Add note**. To move a page note, edit its page number and save. For PDFs, count from the first page in the file. Notes on text and images stay with the selection.

In [**Settings → Note window**](note-size.webp), adjust width and height independently from 90% to 110% in 1% steps. Click either percentage to reset it to 100%. Rillo remembers both settings across books on this computer.

The same percentages apply in [Edit](note-window.png), [Read](note-read.png) and Canvas. The window fits smaller screens and gives drawings extra width when space allows. [Watch the same note resize in Read and Canvas](note-views.webp) · [Textbook and license](credits.md#readme-demos)

- Write `$x^2$` inline or `$$x^2$$` for a display equation. **Σ** wraps a selection. The result appears as you type. Notes, chats and Markdown books also accept `\(…\)` and `\[…\]`.
- **⌘E** switches between Edit and Read. Read renders tables, lists, links, code and math. Click a display equation to enlarge it or copy its LaTeX.
- In **Notes**, click the text to read a note, or its excerpt or page to return to the book. Saved Codex answers remain editable and keep their citations.

## Canvas notes

Choose **Notes → Add canvas note** or **⌘N → Canvas**. A sketch and Markdown can share a note. Each canvas holds up to 1,500 items and 150,000 drawing points. If you use Library Sync, update all your computers to 1.15.1 or later before exceeding 1,000 items.

The canvas follows the book’s paper color, even when the app is dark. [Watch a graph on Sepia paper](canvas-sepia.webp) or [see the interactive view](canvas-sepia.png). When you open a highlight or note, Rillo redraws older Codex figures on the current paper. You don’t need to save the note again. Photos and screenshots keep their original colors.

![A canvas note with a hand-annotated sine graph from Active Calculus and a plot of the gap between sine and its tangent](canvas-notes.png)

[Watch the canvas demo](canvas-notes.webp) · [Figure source and license](credits.md#readme-demos)

- **Pen (P)** and **Highlighter (H)** remember separate thicknesses. Hold **Shift** for straight strokes. **Line (L)** and **Arrow (A)** snap to angles with **Shift**.
- **Text box (T)** adds labels. **Shift-Return** inserts a line and **Return** finishes.
- Use **Insert image (I)**, paste or drop a picture. Drag an edge handle to crop it or drag back out to reveal the original. The note keeps the full image.
- For a [visual from Codex](#add-a-chat-visual-to-a-canvas), double-click it with **Select and move (V)** or choose **Interact**. **Esc** returns to drawing.
- **Plot function (G)** previews expressions like `sin(πx/6)` or `exp(-x^2)`. Choose the x range and select **Plot**. Angles use radians.
- **Select and move (V)** picks an object. Drag on empty paper to select a rectangle. Double-click a label or plot to edit it.
- **Rectangle selection (R)** and **Lasso selection (F)** select everything fully inside the outline, even over an image. Drag inside the selection to move it or drag the round corner to scale it as a group. **Escape** cancels a drag or clears the selection. Each move or resize takes one **Undo**.
- Hold **Space** and drag to pan. Use **+**, **−** and **0** to zoom or fit. Save with **⌘Return**.

[See a lasso around a plot and its labels](canvas-selection.png) · [Watch both selection tools in action](canvas-selection.webp)

### Write on a tablet (preview)

Use trusted private Wi-Fi. The tablet page loads over local HTTP, so someone controlling the network could change it. The paired browser can see this book’s note types, page numbers, drawings, canvas labels, images, clippings and thumbnails. The book file, note text, selected passages, chats and other books stay on the computer.

1. Enable **Settings → Tablet writing**. Select text, a highlight, an image or an area and click the [tablet icon beside Add note](tablet-selection.png). You can also choose **Write on tablet** in [Read](tablet-read.png), Edit or [Canvas](tablet-continue.png).
2. Scan the code or copy the pairing link. Match all six digits on both screens before choosing **Allow tablet**. **Save and allow** also saves your draft or clipping. Invitations expire after two minutes.
3. For more room, tap the [diagonal arrows in the top right](tablet-fullscreen.png) to [enter or exit full screen](tablet-fullscreen.webp). The button appears in supported browsers. You can switch notes in full screen.
4. Write with the pen and scroll vertically with one finger. Tap the hand to draw with a finger and scroll with two. To move sideways or pinch to zoom, tap the lock beside the zoom percentage. Tap it again to lock the new view on the tablet only.
5. On the computer, choose **Shared canvas** to draw together or **Back to book** to read. Choose **Write on tablet** on another note to save your edits and switch without scanning again. For an image, **Add to p. …** appends it to the current canvas instead.
6. Tap the [page label on the tablet](tablet-picker.png) or the arrow beside **Shared canvas** to switch notes. Newly saved notes appear even before you draw. Blank canvases stay in the list for this session and join Notes with the first stroke.
7. Wait for **Saved to computer**, then **End session**. Leaving the book or disabling tablet writing ends access. If disconnected, keep the tab open and reconnect within five minutes or download a picture. Reloading can lose pending edits.

[Watch pairing and handwriting](tablet-writing.webp) · [Tablet drawing tools](tablet-ink.png) · [Annotated canvases](tablet-notes.png) · [Figure source and license](credits.md#readme-demos)

## Ask about the book

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="reading-dark.png">
  <img src="reading.png" alt="Moby Dick beside an empty Codex conversation with Rillo curled up above the question field.">
</picture>

Press **⌘J** to open Codex. To start a new chat from the book or the question field, press [**Control+N** on Mac](new-chat-mac.png) or [**Ctrl+Shift+J** on Windows and Linux](new-chat-windows-linux.png). Find earlier conversations and drafts in **Chat history**.

Choose a model, reasoning effort and speed below your question. Faster tiers may use more of your allowance. If disconnected, run `codex login status` or `codex login`, then choose **Reconnect**. See [Codex CLI](https://developers.openai.com/codex/cli/).

[Resize the sidebar](#arrange-the-sidebars) to give Codex more space. **Settings → Reading companion → Chat font size** changes chat text across books.

- **Choose context.** Click the page chip to preview, pin it across turns or remove it with **×**. Select a passage and choose **Ask Codex**, use **+ → Add pages…** for ranges like `12–14`, or press **⇧⌘X** to [select a diagram](select-area.webp). Use an image-capable model for figures.
- **Compare sources.** Paste screenshots, drop files or choose **+ → Connect folder…** for course material. Attach a sketch or note with **+ → Notes & bookmarks**.
- **Check a reply.** Follow its page links to the book. Select reply text and press **⌘Return** to quote it. The copy button preserves Markdown and LaTeX.
- **Continue later.** Closing chat lets the reply finish. Leaving the book stops it. Each conversation keeps its own messages and draft. A new chat inherits the current model settings, page-sharing choice and Full access setting in that book.

### Explore an interactive graph

Open [*Notes on Diffy Qs*, Figure 8.8](https://www.jirka.org/diffyqs/diffyqs.pdf#page=367) and ask Codex “Can I change the angle in Figure 8.8 and see how much longer a swing takes?” You can try this with **Full access** off.

<picture>
  <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="interactive-graph-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="interactive-graph.png">
  <source media="(prefers-color-scheme: dark)" srcset="interactive-graph-dark.webp">
  <img src="interactive-graph.webp" alt="Moving the release angle slider beside Figure 8.8. The pendulum’s period increases by 0.77% at 20°, 7.32% at 60° and 15.79% at 85° compared with the small-angle prediction.">
</picture>

Move the slider and choose **Enlarge visual**. Press **Esc** to return at the same angle. Reopening the conversation resets the graph. **Save answer to Notes** keeps the explanation. Exporting chat includes the HTML as code. [Sources and credits](credits.md#readme-demos)

### Add a chat visual to a canvas

Choose **Add to canvas** under the graph or in its enlarged view. [Pick a note or highlight](canvas-highlight.png), even if you’ve never drawn on it. Select a passage first to see it at the top of the list. If you sent one passage with your question, look for **From question**. In long lists you can search by text or page number.

Choose **New canvas** to start on the current page. With no notes, highlights or selections, the canvas opens directly. Move the graph into place, draw on it if you like and choose **Save**.

Choose **Interact** to move a slider or select a point on a diagram. **Done** or **Esc** updates the still on the canvas. Choose **Save** to keep your settings with the note, even if you delete the chat. [Watch the graph reopen at 82°](canvas-sepia.webp).

Rillo remembers sliders, number and color settings, checkboxes, radio buttons, menu choices and button presses. It can also restore points you click or drag on a plot. Rillo skips free text, passwords and file inputs. Animations and randomized examples can restart. Rillo draws visible previews locally in isolation. If a figure can’t be redrawn, you’ll see its saved image. Exports and paired tablets use the image from the last save.

With **Full access** on, you can also ask Codex to save a visual from the current reply or recent conversation. Attach a highlight or clipping to add the first figure to it. If two visuals share a title, Codex uses the latest one.

[Save a graph to a highlight](canvas-highlight.webp) · [Draw on a graph](canvas-visual.webp) · [See the finished drawing](canvas-visual.png) · [Figure source and license](credits.md#readme-demos)

### Try a diagram and a page lookup

Import the [Harbor Almanac](../output/pdf/Harbor-Almanac.pdf). On page 3, select the markers and labels with **⇧⌘X**. Choose **Ask Codex**. In [Book access](book-access.png), enable book search and turn off **Avoid spoilers** for this example.

> Which of these markers is tallest? When did the keeper light the lamp on page 4? Check the book and cite both pages.

The eastern marker is tallest. Follow [the citation to page 4](citation.png) to check the time.

![A live Codex reply using a selected diagram and a page lookup](example.png)

### What gets shared

Reading, search, highlights and scan recognition work locally. Sending a question uses your Codex account and includes the title, author, location, recent conversation and references. Page text is limited to 16,000 characters per reference.

- **Book access.** **Search the open book** allows chapter, search, page and image requests. **Avoid spoilers** starts on for each book. It limits lookups, the chapter outline and reused chat excerpts to visible and earlier pages, even after a layout change. The model may already know the story. Changes apply to the next question.
- **Attachments.** Add up to eight references, 32 MiB per file and 64 MiB total. Use images, unlocked PDFs, DOCX text, Markdown or UTF-8 files. Codex receives a preview and can request more pages. Sent attachments stay in chat history. Unsent files and pins clear when switching chats or books.
- **Canvas and visuals.** Attaching a drawing shares a picture and object descriptions. Image-capable models can see previews. Interactive HTML runs in an isolated frame without network, book or app access.
- **Connected folders.** Read-only access includes matching names, excerpts and PDF page images. Choose a folder you trust to share. Book spoiler limits exclude these files. Rillo skips links and dotfiles and reads PDFs up to 32 MiB and Markdown or UTF-8 text up to 2 MiB. **Remember for this chat** reconnects the folder. **×** forgets it. Earlier replies remain.

**Full access starts off for each book.** The lock beside **+** enables it immediately and replaces any connected folder. Codex can run commands, use the network and read, change or delete files available to your account without further confirmation. Commands can bypass Rillo’s lookup limits. Files and command output may be sent to Codex. Use this only with trusted material and back up important files.

With Full access and **Avoid spoilers** off, you can discuss an earlier reply even if Undo removed the page it referred to. Page requests always use the current book. Older replies without a record of what Codex saw stay visible in chat, but Rillo leaves them out of follow-ups while some pages are off limits.

With Full access, Codex can find and read saved notes in the open book without you attaching them. Try “Check the purple term in my handwritten solution on page 44.” An image-capable model can see the saved canvas when it reads the note. **Avoid spoilers** limits note lookups to visible and earlier pages. Turning off **Search the open book** disables page lookups but still permits note lookups with Full access.

Rillo checks the sources of a note’s text and drawings as well as its page. For example, adding a picture from page 5 to a page 1 note keeps the note out of spoiler-limited lookups until you reach page 5 or remove the picture. For older notes, Rillo uses the source information still available.

Ask Codex to edit any saved note in the open book, including one you wrote by hand or saved in another chat. Try “Add both solutions to my Lecture 3 note on page 25” or “Move the arrow in my diagram on page 44.” Codex can update the Markdown and individual canvas items in place. If several notes match, describe which one you mean. When Codex offers numbered choices, reply with the label it shows, such as `@note2`.

For **Select area**, enable **Search the open book** and choose a model with image support. Codex can find an equation block, figure or diagram and save a clipping with the note. On [page 367 of *Notes on Diffy Qs*](https://www.jirka.org/diffyqs/diffyqs.pdf#page=367), try “Use Select area to pin a Markdown note to both plots in Figure 8.8. Explain why the period increases.” To move the same note, ask “Reattach it to the last two equations on page 366 and keep the Markdown.”

[Watch Codex check a handwritten inequality and pin an explanation to Figure 8.8](codex-notes.webp) · [See the saved note’s source](codex-notes.png). The demo uses scripted replies.

For book edits, try “Correct this chapter in place.” Rillo checks that the edited library copy opens, keeps the initial import and offers one **Undo edit**. Page numbers and highlights can shift. Ask for a separate revision to keep both editions.

Click **Full access** again to stop the reply and forget permission. Completed external writes remain. Hiding chat keeps access active. Switching chats or leaving the book ends the session, and returning restores saved permissions. With Full access off, the CLI runs a temporary read-only session with the enabled reader tools.

## Books, documents and scans

| Kind | Supported inputs |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------- |
| E-books           | EPUB, Kobo EPUB, unpacked EPUB packages, compatible iBooks files, MOBI, AZW, AZW3, KF8, PRC, FB2, FB2.ZIP, FBZ and FB3 |
| Fixed pages       | PDF, compatible AZW4 Print Replica, DjVu, image-based fixed-layout EPUB and multi-page TIFF                            |
| Comics            | CBZ, CBR, CBT, CB7 and supported image archives in ZIP, RAR or 7z                                                      |
| Writing and notes | Markdown, TXT, HTML, XHTML, DOCX, DOC, RTF, ODT, WordML and WebArchive                                                 |
| Other books       | PalmDOC PDB, TCR, HTMLZ, TXTZ, ZHTML and ZIP collections                                                               |
| Pictures          | JPEG, PNG, GIF, WebP, BMP, AVIF, HEIC, HEIF and TIFF                                                                   |

**EPUB typography.** In the starter edition of *Alice’s Adventures in Wonderland*, search for “Fury said to” in Chapter III. The [Mouse’s Tale](epub/mouse-tale.png) winds like a tail, even in [larger type](epub/mouse-tale-large.png). You can still select and highlight the words across lines.

**PDFs and scans.** Open protected PDFs with the password each time. Use **Page labels** to jump to a printed number like `iv`. Citations use file positions. Choose **Recognize text** for a page or **Search → Recognize scanned pages** for the document. Rillo caches results from Apple Vision on macOS and English or Russian Tesseract on Windows and Linux. Check the original before relying on recognized text.

**Markdown.** Headings become chapters. Include the parent folder or a ZIP for local illustrations. Rillo skips remote images, absolute paths and symlinks. Reimport a changed file to keep a separate version.

**Compatibility.** Use DRM-free books. Layout changes can renumber reflowable pages. Publisher scripts and some complex layouts are unsupported. Outside macOS, convert DOC, WordML, WebArchive, HEIC and HEIF first. RTF, ODT and older formats may need [calibre](https://calibre-ebook.com/).

## Keyboard shortcuts

| Action                                 | Shortcut              |
| -------------------------------------- | --------------------- |
| Add books                              | ⌘O                    |
| Create a folder                        | ⇧⌘N                   |
| Search the library or book             | ⌘F                    |
| Turn pages                             | ← / →                 |
| Jump to a page                         | ⌘G                    |
| Contents                               | ⇧⌘T                   |
| Reading settings                       | ⇧⌘A                   |
| Scale the app                          | ⌘+ / ⌘− / ⌘0          |
| Show or hide reader controls           | F                     |
| Bookmark this page                     | ⌘D                    |
| Add a note                             | ⌘N                    |
| Switch note view                       | ⌘E                    |
| Save a note                            | ⌘Return               |
| Notes and highlights                   | ⇧⌘H                   |
| Select an area                         | ⇧⌘X                   |
| Ask Codex                              | ⌘J                    |
| New Codex chat on Mac                  | Control+N             |
| New Codex chat on Windows and Linux    | Ctrl+Shift+J          |
| Quote selected reply text              | ⌘Return               |
| Send a question or insert a line break | Return / Shift Return |
| Back to library                        | ⌘L                    |
| Close a panel or selection             | Esc                   |
| App settings                           | ⌘,                    |

**Ctrl +**, **Ctrl −** and **Ctrl 0** enlarge, reduce and reset app scale on every platform. Mac also accepts **Command**.

## Sync across computers

Each computer keeps a complete offline copy of your books, edits, positions, annotations, chats, drafts and sent attachments. Sync is optional.

### Set up the first computer

1. Open **Settings → Library Sync → [Set Up Sync](library-sync.png)**. Check available space on each computer and in the cloud.
2. Use a private Koofr folder, connect with a [separate Koofr app password](https://koofr.eu/help/koofr_with_webdav/which-password-to-use-when-connecting-via-webdav/) or choose **Other options** for HTTPS WebDAV or a two-way synced folder. Keep the new `Rillo` subfolder separate from your local library.
3. Choose **Show Recovery Key**. Save it outside the synced folder. Without the key or a trusted computer, you cannot unlock the cloud copy. Wait for the first upload. **Saved to folder** confirms the local write only.

### Add another computer

Connect to the same location after the folder downloads. Choose **Use recovery key** or **Request Approval**. On a trusted computer, enter the new computer’s code in **Manage Sync → Approve Computer** within 24 hours. Approval grants access to the whole library.

Rillo merges existing books. Return to the shelf to apply incoming changes to the open book. Concurrent edits preserve both versions. An extra reading position becomes a bookmark. Edits take priority over simultaneous deletions.

### Timing and privacy

Sync runs only while a Rillo window is open. The default **Adaptive** schedule checks every five minutes and can sync sooner after edits. To change it, open **Settings → Manage Sync → [Sync schedule](sync-schedule.png)** and choose **[Every 5 minutes](sync-schedule.webp)**, **Every 15 minutes**, **Hourly** or **Manual**. Before switching computers, choose **Sync Now** and wait.

On Mac, Library Sync no longer uses Keychain. If you synced with Rillo 1.11.4 or earlier, save your recovery key before updating. After the update, reconnect to the same folder or account using your key or approval from another trusted computer. Choose your preferred schedule again.

If Rillo can’t save your sync settings securely, reconnect after restarting.

Rillo encrypts files before upload. Providers can see sizes and timing. App scale, note window size, Codex sign-in, access controls, connected folders, tablet settings, updates and recognition caches stay local.

**Disconnect** keeps both copies. Revoke old devices’ cloud sessions or app passwords separately. A device with files and the key can still read them. Deletions sync, and encrypted history can use cloud space. Keep an independent backup.

## Keep your library

Quit Rillo and copy the entire folder, including the database and `Books`. Protect this backup. The local library can contain private text and images and has no separate Rillo encryption.

| System | Library folder |
| --- | --- |
| macOS | `~/Library/Application Support/Rillo Reader` |
| Windows | `%APPDATA%\Rillo Reader` |
| Linux | `$XDG_CONFIG_HOME/Rillo Reader` or `~/.config/Rillo Reader` |

For Markdown copies with pictures, use **Notes → Export** or **Chat history → Export current chat…**. Note filters apply to the export.
