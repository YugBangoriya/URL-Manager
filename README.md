<div align="center">

# URL Manager

### A home for every link worth keeping.

**Built for one person. Designed like a product.**

[**Live demo**](https://url-manager-yugbangoriya.vercel.app) &nbsp;·&nbsp; [**First version**](https://yugbangoriya.github.io/URL-Manager/url-manager.html) &nbsp;·&nbsp; [**Wiki**](https://github.com/YugBangoriya/URL-Manager/wiki)

![Live](https://img.shields.io/badge/Live-Vercel-b7410e?style=flat-square&logo=vercel&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20Auth-b7410e?style=flat-square&logo=supabase&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-5-b7410e?style=flat-square&logo=vite&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-Vanilla-b7410e?style=flat-square&logo=javascript&logoColor=white)
![Cost](https://img.shields.io/badge/Running%20cost-%E2%82%B90-b7410e?style=flat-square)

</div>

---

<div align="center">

## Preview

<table>
<tr>
<td align="center">

<img width="420" height="199" alt="URL Manager, visitor view, desktop, dark theme" src="https://github.com/user-attachments/assets/57886bae-3ff6-447f-b1fd-3ff7ed716101" />

</td>
<td align="center">

<img width="420" height="199" alt="URL Manager, visitor view, desktop, light theme" src="https://github.com/user-attachments/assets/048813dd-b086-476a-b751-18f8c6bdd565" />

</td>
</tr>
<tr>
<td align="center">
  
<img width="420" height="199" alt="URL Manager, owner view, desktop, light theme" src="https://github.com/user-attachments/assets/d96f693f-d17e-40a1-a3e6-965249e3e1fb" />

</td>
<td align="center">

<img width="210" height="358" alt="URL Manager, visitor view, phone, dark theme" src="https://github.com/user-attachments/assets/5f3af63f-ad6f-42d7-a3aa-5cbd92ea42f3" />

</td>
</tr>
</table>

<sub>Top: the visitor view in dark and light. Bottom: the owner view in light, and the phone layout. Click any image to enlarge it.</sub>

</div>

---

## The problem

Links pile up faster than I can organise them. Websites for college, references for business, interfaces I liked, project ideas I couldn't build yet, Instagram reels I saved and never opened again. Over time they scattered across browser bookmarks, Notion pages, Google Drive folders and Instagram's saved tab: four places, with four different ideas of how a link should be stored.

Each of those tools can hold a link. None of them is built around the thing I actually do, which is drop a link somewhere in a few seconds and find it again in a few seconds. Notion and Drive are built for something bigger, so every save costs more clicks than a link deserves. What I wanted was closer to the URL manager inside Opera GX: folders, links, and nothing in the way.

So I built it. For one user, me, with no plan to turn it into a product. That constraint turned out to be useful. With exactly one person to answer to, every decision had a clear test.

## What it is

URL Manager organises links in three levels. **Sheets** are listed in a sidebar on the left (on a phone they become a row of chips at the top). Each sheet opens as one page that holds all of its **folders**, which collapse and expand, with chips that jump straight to any folder. Each folder holds **links**, shown as cards with three optional fields: name, URL and description. Nothing is required, so saving a link is never blocked by a form. Sheets and folders can also hold a notepad.

- Edit anything in place: click a name, URL or description, type, press Enter. No popups.
- Rename sheets and folders where they are: the pencil beside a sheet, or a double-click on a folder name.
- Open any link in a new tab with one big button. Copy, Move to other Sheet and Delete sit under a **More** (⋯) button on each card.
- Search every sheet, folder and link at once. Picking a result jumps to the link and highlights it.
- Drag to reorder sheets and folders in the sidebar. Drag a card within its folder or into another folder, or use **More → Move to other Sheet**: the card waits in an **Unsorted links** box on that sheet, which only shows while it holds cards. On a phone, press and hold the Drag button on a card.
- Keep a **notepad** in any sheet or folder for what doesn't belong on a card. It saves as you type and stays in sync on every device. It stays private unless you switch on *Visible to visitors* on a public sheet.
- **Expand all** and **Collapse all** open or close every folder of a sheet, and an arrow beside SHEETS shrinks the sheet list to the sheet you're in.
- Every sheet shows when it was last edited, so it's easy to tell whether a backup is out of date.
- Dark by default, with a light mode. Works on a phone. (Reordering sheets and folders still needs a mouse; cards can be moved by touch.)
- Export everything, notes and tick marks included, as a JSON backup, and import it back whenever you need to. The three owner tools (**Export backup**, **Import backup** and **Export as PDF**) sit at the top right.
- **Export as PDF** lets you pick sheets, folders and notepads and downloads a clean white page of tables, one row per link: Name, URL and Description.
- Switch on **Tick boxes** for a sheet and every card gets a small checkbox. Tick a card and it turns green: places visited, skills installed. Only you can see it.

## It started as one HTML file

The first version had three rules: it had to cost ₹0, it had to have no backend, and it had to run by simply opening a file in a browser. The data lived in the browser's local storage, and GitHub Pages hosted it for free.

It came together in about a week, in five stages (shell and sheets, folders and links, search, export and light mode, polish and mobile). Each stage became its own commit, so the history of this repository is also the build log.

A few small decisions from that version are still the ones I care about most:

- **Tabs sit at the bottom**, like a spreadsheet, because that's where my hands already expect them. (The third version moved sheets to a sidebar; the reason is below.)
- **Editing is inline**, because a popup turns "copy a link quickly" into three clicks.
- **Every sheet carries a last-edited date**, so I can tell at a glance whether my Google Drive backup still matches the app.
- **Deleting asks for confirmation, and the confirm button never appears where the trash icon was.** A double-click can't delete anything.

It did exactly what I had asked it to do. Which is when I started noticing what I hadn't asked for.

## Where one file stopped being enough

A browser's local storage belongs to one browser on one device. My laptop and my phone were two separate libraries. Worse, the same app opened from a file on my laptop and from the GitHub Pages link counted as two more, because each address keeps its own storage.

Export and import bridge that gap, but only by hand. I wanted to open the app on my phone and find my links already there.

Automatic sync needs something in the middle, so the real question was which something. I weighed four options:

| Option | What decided it |
|---|---|
| Keep manual export and import | Free and simple, but it was the problem, not the answer |
| Store the data as a file in GitHub through its API | Free, but needs an access token sitting in the browser |
| Firebase / Firestore | I had used it before and knew the free tier asks for billing details |
| **Supabase** | Free plan, no card, a real PostgreSQL database, logins built in |

Supabase won. There were two reasons to move, and I'd rather be upfront about both. The practical one: I want the same links on every device without thinking about it. The other: I wanted this project to be more than a clever file. I wanted to work through the decisions real products have to make about data, logins, permissions and deployment.

## The second version: same product, real foundation

| | First version | Current version |
|---|---|---|
| Where the data lives | Browser local storage | Supabase (PostgreSQL) |
| Devices | One browser at a time; move data by hand | Every device, automatically |
| Who can see it | Whoever opens their own copy | Public sheets: anyone. Everything else: only me |
| Who can change it | Anyone, on their own copy | Only me, after logging in |
| Hosting | GitHub Pages | Vercel |
| Build | None. One file | Vite, vanilla JavaScript, no framework |
| Running cost | ₹0 | ₹0 |

Two design decisions shaped it.

**One address, two modes.** There is no separate demo page. Anyone who opens the link without logging in lands in *viewer mode*: read-only, a banner across the top, and only the sheets I've marked public (the globe icon beside the sheet name). When I log in, the same page becomes the full manager with every sheet. Same interface, different permissions.

**The page can lie; the database can't.** In viewer mode the edit buttons aren't just disabled, they're absent. But hiding buttons proves nothing, because anyone can open the browser's developer tools and call the API directly. The real lock sits in the database. Row Level Security policies in PostgreSQL decide what every request may read or write, so private rows are never returned to a visitor and a visitor's write is never accepted, whatever the page does. The only things visible in the page's source are the project address and a public key that is safe to expose by design. The powerful admin key never goes near the frontend.

The look didn't change: the same palette (`#020101` and rust `#b7410e`) and the same fonts (Syne, DM Mono, DM Sans). The product is the same. The foundation is what moved.

The full reasoning, data model and an honest list of trade-offs are in [Architecture and Security](https://github.com/YugBangoriya/URL-Manager/wiki/2.-Architecture-and-Security).

## The third pass: a new layout

Once the app was in daily use I wanted to rework the layout and the information hierarchy: how sheets, folders and links are laid out and found. On a phone the old table even had to hide the description column. So I redesigned the layout and **nothing else**. The rule for the whole phase: the colours, fonts, data model, login and database rules stay exactly as they are, so any risk sits in how the page is drawn and never in how my data is stored.

What changed:

- **A left sidebar** lists the sheets and the folders of the open sheet. The theme switch and log out live at the bottom of it. (Export and Import moved to the top bar in the fifth pass.)
- **Each sheet is one page.** A heading with a small controls panel (visibility, last edited, how many folders and links, delete), then every folder in order, with chips that jump to any of them.
- **Links are cards** with a letter tile, the name, the URL and the description. Editing is still in place.
- **A phone layout**, with sheets as chips at the top and a rename pencil beside the title.
- **Small, quick motion**, switched off for anyone who asks their device for reduced motion, plus a short splash screen while the data loads.

How I kept it safe:

1. I compared ten prototypes against three pass/fail tests: every field editable in place on the main screen, every folder of a sheet visible together, and no new feature or data. I picked Focused Link Cards and adapted it so it passed all three.
2. I tested through a **second login in the same project**. The database's own rules kept that login away from my real rows, so I never had to use my own account while building.
3. I built it in four stages on a Git branch, tested each stage before the next, and checked after every one that the colour definitions were identical to the live app.
4. I tested the exact build on a preview before merging, which found one real bug (double-click rename on the open sheet) that I fixed before it went live.

The story of that phase is in [The Build Chronicle](https://github.com/YugBangoriya/URL-Manager/wiki/1.-The-Build-Chronicle).

## The fourth pass: moving cards, notepads and small refinements

After the new layout had been in daily use for a few days, there were four things I wanted that it couldn't do: move a link to a different folder or sheet, write notes next to the links, press fewer buttons on a card, and move cards by touch on a phone. It was the first phase since the move to Supabase that needed something new in the database, so the rules were stricter than before.

What changed:

- **Cards have three buttons.** A larger Open, a **More** menu (Copy link, Move to other Sheet, Delete) and Drag. Visitors see Open and Copy only.
- **Cards can move.** Between folders by dragging, and to another sheet through More. A card moved to another sheet lands in an **Unsorted links** box there, which exists only while it holds cards. It needed no new data: it is an ordinary folder under a reserved name that the page keeps out of sight.
- **Notepads.** One per sheet and per folder, optional, saved as you type and synced across devices. If a note changed on another device while you were typing, the page shows both versions instead of overwriting either. Each notepad has a *Visible to visitors* switch, off by default.
- **Small refinements.** Folders can be renamed by double-click in the sidebar, card names wrap instead of being cut off, the sheet list can shrink to the open sheet, Expand all and Collapse all, and a solid bar behind Add Folder so nothing underneath can be clicked by mistake. That last change removed the fade behind the bar, which had been the app's only gradient.

How I kept it safe:

1. The notes live in **one new table**. The sheets, folders and links tables, and every rule on them, were not touched. Notes stored inside the existing sheet and folder records could have been read by visitors on public sheets, whatever the page hid. A separate table has its own rules.
2. The database change was one all-or-nothing script. I saw it explained in plain words first, it was tested on a stand-in database for the privacy rules, and I approved it in writing before it ran.
3. Everything was built in five stages on Git branches, tested only with the second login, and released in three pull requests, each after a fresh Export and a preview test. My links were unchanged after every release.
4. The colour definitions were compared with the earlier version after every stage and are identical.

The story of that phase is in [The Build Chronicle](https://github.com/YugBangoriya/URL-Manager/wiki/1.-The-Build-Chronicle).

## The fifth pass: the top bar, a PDF export and tick boxes

Two things were missing after a few weeks of daily use. I wanted to hand a sheet to someone as a document, and I wanted to track which of the places and tools I had saved I had actually tried, without the answer being visible to anyone who opens the public link.

What changed:

- **The owner tools moved to the top bar.** Export backup and Import backup left the sidebar for bordered buttons at the top right, next to a new **Export as PDF**. Search now starts where the main area starts. That gave the sidebar back to sheets and folders.
- **Export as PDF.** A small window lists every sheet; open one to pick its folders and notepads, or tick everything. The result is a white A4 page per sheet with orange headings and a table per folder, three columns only, with my name at the bottom right. Web and email addresses stay clickable. If a name contains something the PDF font can't draw (emoji, Hindi or Gujarati letters, the rupee sign), the window tells me first and prints a "?" in its place.
- **Tick boxes.** A switch in each sheet's controls panel, off by default, turns on a small checkbox at the bottom right of every card when the mouse is over it. A ticked card turns green and stays green. Switching the boxes off hides the green but keeps the ticks. Backups carry them, and importing a backup restores them.

How I kept it safe:

1. The ticks live in **one more new table**, again in a table of their own for the same reason as the notes: a visitor's read of a public row returns every column, whatever the page hides. This one has no visitor access at all, and not even I can remove a tick row directly. A row goes away only when its sheet or card does.
2. The database change was one all-or-nothing script, explained in plain words first, tested on a stand-in database, and approved in writing before I ran it once. After it ran, a read-only query on the live project confirmed there is no visitor permission on the new table.
3. The page that visitors get never even asks for the ticks.
4. The PDF is built in the browser from what is already on screen. It writes nothing to the database. It is the first time I added packages (a PDF library and its table add-on), so I pinned exact versions, loaded them only when the button is clicked, and checked that the security audit showed nothing new.
5. Two releases, each after a fresh Export and a preview test with the second login. My links were unchanged.
6. The shared colour definitions are identical to the earlier versions. The green is the one new pair of colours, and it exists only on a ticked card.

The story of that phase is in [The Build Chronicle](https://github.com/YugBangoriya/URL-Manager/wiki/1.-The-Build-Chronicle).

## How it was built

I didn't write this code line by line, and I won't pretend otherwise. AI wrote it; I directed it. What I wanted to find out was whether the quality of the result depends on the quality of the instructions. In this project it did, every time.

The method was simple, and I kept to it. Before any code, a product document: what this is, why it exists, the design system, the data model, every decision already made. Then a task list that cut the build into stages small enough to finish in one sitting. Each stage got a fresh chat that began with those documents, and ended with a written summary of what was built, what was confirmed working and what was still open. That summary became the first thing the next chat read. The AI was told to ask questions instead of guessing, and to stop at the end of each stage instead of running ahead.

When the project changed direction, the same method absorbed it: update the product document and task list first, then build. The move to Supabase went through exactly that.

The templates are in [The Method](https://github.com/YugBangoriya/URL-Manager/wiki/4.-The-Method), and the whole story in order is in [The Build Chronicle](https://github.com/YugBangoriya/URL-Manager/wiki/1.-The-Build-Chronicle).

## Try it

- **[Live app](https://url-manager-yugbangoriya.vercel.app)**: you land in viewer mode. Look around, search, copy a link. You can't edit anything, and that's the point.
- **[First version](https://yugbangoriya.github.io/URL-Manager/url-manager.html)**: runs entirely in your own browser. Whatever you add stays on your device and nobody else's copy shares it.

## Build your own

You can run your own copy for ₹0. Nothing in the process asks you to write code, only to copy, paste and click.

1. Fork this repository.
2. Create a free Supabase project and run `supabase-schema.sql`, then `supabase-add-notes.sql`, then `supabase-add-checks.sql`, in its SQL editor (one after the other, each once).
3. Create your one user account in the Supabase dashboard, then switch off new sign-ups.
4. Copy `app/.env.example` to `app/.env` and paste in your project URL and anon key.
5. Run it locally with `npm install`, then `npm run dev`.
6. Deploy to Vercel with the root directory set to `app`, adding the same two values as environment variables.

The complete walkthrough, including a table of everything that went wrong for me and how I fixed it, is in [Build Your Own](https://github.com/YugBangoriya/URL-Manager/wiki/3.-Build-Your-Own). If you'd rather use the same method to build a different personal tool, start with [The Method](https://github.com/YugBangoriya/URL-Manager/wiki/4.-The-Method).

## Things worth knowing

- **Free Supabase projects pause after about a week of low activity.** If the live demo ever shows an error, that's the likely reason. One click in the Supabase dashboard brings it back with its data.
- **The free plan has no automatic backups.** That's why Export exists. It saves everything, notes and tick marks included, as a JSON file, and Import can bring it back. Import only ever adds: the file arrives as new private sheets at the end of your sheet list, and nothing already in your library is replaced or deleted.
- **Public means public.** Anything in a public sheet can be read by anyone with the link. Private sheets stay private. A note is visible to visitors only if its own switch is on.
- **Notes are text in the database, not a vault.** Don't keep passwords in them.
- **Tick marks are private to the owner.** Visitors never see them, even on a public sheet. They load once per visit, so another device shows a change after a reload.
- **The PDF export can't draw every character.** It uses a standard font, so emoji and non-Latin scripts print as a "?" (the export warns you first).
- **It is single-owner by design.** If you run your own copy, you are its only user.

## What I left out on purpose

Multiple users and teams, real-time collaboration between people (notepads sync between my own devices, nothing more), nested folders, tags, link previews and favicons, undo and redo, a custom domain. Each is a reasonable feature. Each is also a bigger product than the one I set out to build.

## Repository

```
URL-Manager/
├── url-manager.html        First version: the single-file app (still works)
├── supabase-schema.sql     Tables, security policies, indexes. Run once in Supabase
├── supabase-add-notes.sql  Adds the notes table. Run once, after the schema
├── supabase-add-checks.sql Adds the tick marks table. Run once, after the notes script
├── app/                    Current version (Vite + vanilla JavaScript)
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   ├── vercel.json
│   ├── .env.example        The two values you fill in
│   └── src/
│       ├── supabase.js     Connects to Supabase
│       ├── auth.js         Login, logout, session
│       ├── db.js           Every database operation
│       ├── notes.js        Notepads: saving, live sync, visitor switch
│       ├── checks.js       Tick marks: loading and saving (owner only)
│       ├── pdf.js          Export as PDF: picker and builder (loaded when used)
│       ├── main.js         App logic and rendering
│       └── style.css       Design system
├── README.md
└── LICENSE
```

## Documentation

The [wiki](https://github.com/YugBangoriya/URL-Manager/wiki) holds the detail this page leaves out.

| Page | What's in it |
|---|---|
| [1. The Build Chronicle](https://github.com/YugBangoriya/URL-Manager/wiki/1.-The-Build-Chronicle) | The full story in order: the brief, the build, the questions that changed direction, the migration |
| [2. Architecture and Security](https://github.com/YugBangoriya/URL-Manager/wiki/2.-Architecture-and-Security) | How it works, the data model, what each security layer protects against, and the honest gaps |
| [3. Build Your Own](https://github.com/YugBangoriya/URL-Manager/wiki/3.-Build-Your-Own) | Step-by-step setup for your own copy, with troubleshooting |
| [4. The Method](https://github.com/YugBangoriya/URL-Manager/wiki/4.-The-Method) | The AI-directed workflow, with reusable templates |

## About the builder

Built by **Yug Bangoriya**, a BSc Computer Science student with a minor in Entrepreneurship at Ahmedabad University. This is a personal project. The other project I'd point to is [SGA-Software](https://github.com/YugBangoriya/SGA-Software), a business management system built for a real CNG fitment centre in Rajkot ([wiki](https://github.com/YugBangoriya/SGA-Software/wiki)).

[LinkedIn](https://www.linkedin.com/in/yugbangoriya) &nbsp;·&nbsp; [Medium](https://medium.com/@yugbangoriya)

---

*Built by Yug Bangoriya · 2026 · See [LICENSE](LICENSE)*
