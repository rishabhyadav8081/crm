# Brands in House CRM

React and Express agency workspace backed by MongoDB Atlas.

## Run the CRM

Use Node.js 22.12 or newer. Install dependencies with `npm ci` on a new checkout. Keep the Atlas connection and administrator settings in `backend/.env`.

Open two terminals in the CRM folder.

- Backend on port 3000 — run `npm run dev:backend`. It restarts when backend source files change.
- Frontend on port 5173 — run `npm run dev`.

Open [http://localhost:5173](http://localhost:5173). Vite proxies API, photo and live alert requests to the backend on port 3000. The backend connects to Atlas before accepting requests. All CRM records and login sessions are read from and written to Atlas. You can check backend health at [http://localhost:3000/api/health](http://localhost:3000/api/health).

If an older CRM process already occupies port 3000, stop it once with Ctrl+C in its original terminal before starting the new backend in watch mode. For production, `NODE_ENV=production npm start` keeps the combined frontend and API deployment using the configured HTTPS origin.

## Passwords and account settings

Click your name or avatar to open My profile. All roles, including Admin, can change their own password after confirming their current password. New passwords must be at least 8 characters and at most 72 UTF-8 bytes. The password is hashed and stored in Atlas; other sessions are revoked and the current session stays active. Log out from My profile and confirm the action.

`ADMIN_PASSWORD` and `ADMIN_EMAIL` are used for initial admin bootstrapping. Once the administrator exists, restarting the application does not replace their database password with the environment password. Keep the bootstrap settings private.

## Users and roles

Admins and HR open **Users & roles** to create roles, add people and assign roles. A new installation starts with Video Editor, Graphic Designer, Cameraman, Director / DOP, Script Writer, Social Media Manager, Marketing, Tech, Intern, Manager, HR, Accounts and Client.

A role has a name, an access level and, for staff, a type of work. The type of work decides whether someone sends finished files to the content box (editing or design), schedules and posts (social media), only sees shoots (camera), or does not use the calendar (script writing). Accounts created before roles existed keep their access, and their old job title still decides their type of work until someone gives them a role.

- One person can have several roles, such as Manager and Accounts, and gets everything those roles allow. A client account cannot have another role.
- Only admins and people with an Accounts role can open the Accounts section. Several people can have it.
- A manager without Accounts can add expenses under **My expenses**. They see only their own entries, with no totals, budgets, bills or campaign costs.
- HR can give Staff, Manager and Client access. Only an admin can create or change people with HR or Accounts access, and only an admin can delete accounts.
- Nobody can change their own role, and the access of a role is fixed while people have it.
- People sign in with their username or their email. An admin can set a new username or password with **Edit**.
- **Add team from file** reads a private JSON file: `{ "type": "bih-team", "people": [{ "name": "", "username": "", "password": "", "roles": ["Manager"] }] }`. Without a password, the CRM makes a temporary one and shows it once. Afterwards it lists staff accounts that are not in the file, so an admin can delete them. Never add this file to the public repository.
- A Client account belongs to one client. It only sees that client's own content once it is ready and has a date. Content shared with another client is left out. The server refuses every other request from a client account. See [Client portal](#client-portal).

## Work board, approvals and shoots

### Work board

**Work board** shows who does what. Admins, managers and social media managers arrange it. Everyone else sees **My work**: their own tasks in the order to do them.

- **Week**: drag a task to another person or day. Work without a person waits in **Unassigned**.
- **Line-up**: each person's tasks as steps 1, 2, 3. Priority tasks are red and always first, then the nearest deadline. Drag a card to change its place.
- **Start** and **Pause** record time. Starting a task pauses the person's other tasks, and one run counts for 10 hours at most.
- Creatives, stories and videos for a client complete when their files are approved. Other work is marked done by the person.
- **Productivity** (managers and admins) shows done, on-time, late and returned work, and time, for a month.
- **Fixed monthly** creates each client's regular work at the start of the month and spreads the deadlines from Monday to Saturday. A generated task that is deleted is not created again.

### Drop box and approval

People drop finished work in **Drop box**, under a client and, if they want, a project or one of their tasks. It carries their name. A manager **and** an admin approve every post. Only then can a social media manager, manager or admin post it. An admin can change this to one approval. Sending work back needs a comment and reopens the task. A scheduled post that is not approved by its time is not posted. Content that was ready before this version counts as approved.

### Shoots and the camera team

A role with the **Camera** type of work opens only My shoots, Drop box and My payments, and a project step while it is theirs. An older role with the Shoot type of work and a name such as Cameraman counts as Camera.

- Shoots have one or more clients, a date, time, location and camera people. A manager, admin or social media manager reschedules them or marks them done. The camera person sees the name, date, time and location only.
- Camera people make named folders and drop raw files. **Create task** turns a folder into a task, and its editor can download the files. **Duplicate** gives the same work to someone else.
- **Shoots > Camera payments > Paid per shoot** makes a camera person a vendor. Their payment is entered when the shoot is marked done. **Withdraw** creates a purchase order up to the balance. After approval by a manager and an admin it becomes a vendor bill, and the balance follows the payments that Accounts records.

## Monthly creatives, bulk upload and transfers

- **Combined tasks**: fixed monthly work can be one task for the whole month, such as 12 creatives, instead of 12 tasks. It shows how many files were sent, goes to review when all are there, and completes when all are approved. Reports still count every creative. **Work board > Fixed monthly > Combine them** changes existing creatives and stories. Tasks that someone started are left alone.
- **Bulk upload**: in the task, the Drop box and the content box. Drop a ZIP or many files. Every folder in a ZIP becomes a set. Files can be rearranged into single posts, sets of any size, or sets made by hand, and linked to a combined task, one task for each post, or a project. The ZIP is opened in the browser, up to 200 files and 4 GB. Only what was sent counts as done. The rest stays open. Anything beyond the plan is saved, not sent for approval. It is offered in the client's next task, such as next month's, where the person selects it and sends it without uploading again. **Drop box > Saved for later** lists it.
- **Approve several**: managers and admins can look through all waiting posts and approve them together.
- **Transfers**: anyone can ask to pass their own task, project stage or substage to someone else, with a reason. A manager or an admin approves or declines. It does not move before that. Managers and admins can transfer their own work directly.
- **Instagram video with a creative as its cover**: when a picture is posted on its own, **Add video** lists the client's videos. Instagram gets the video as a reel with the creative as the cover, and other platforms get the creative. The video has to be approved before the posting time.

## Client page

**Clients** opens one page for each client, with everything about them:

- **Details & login**: contact details, and the username for the client portal. An admin can select **Create logins** on the list to make a login for every client that has none. Passwords are shown once. **New password** replaces a forgotten one.
- **Accounts**: billing company, GST, items, payment terms and bills. Only admins and people with Accounts see this. Choose **Automatically every month** and a bill date, and the CRM creates the bill on that day. A date that has already passed starts next month. A month that already has a monthly bill, or whose automatic bill was deleted, is left alone.
- **Monthly content**: single creatives, creative sets, reels, videos and stories. The CRM creates these tasks every month.
- **Social profiles**: the accounts that the calendar posts to.
- **Contract**: the signed MoU. An admin uploads it, Accounts can read it, and the client sees the newest version in their portal. Managers cannot open it.

People with Accounts who are not managers also see Clients, and can change details and billing.

## Client portal

Create the login in **Users & roles** with the Client role and choose the client. The client then sees:

- **Home**: posts and tasks for a month, and the amount due.
- **Calendar** and **Media**: their ready, dated content.
- **Tasks**: they ask for work. It shows under **Tasks** for managers and admins, who approve it with a deadline and people, or decline it with a reply. Approving creates a normal task. The client sees its progress, never the people, comments or internal instructions.
- **Bills**: their bills, payments, reminders and a PDF of each bill.

Admins and people with Accounts access manage **Accounts > Invoices & quotations**, where they record payments and send reminders. A reminder always shows in the portal. It is also emailed when `SMTP_URL` and `MAIL_FROM` are set. **Open in WhatsApp** prepares a message when the client has a phone number saved. **Vendor bills** are separate: they are what the business owes.

### Quotations

Open **Accounts > Invoices & quotations > Quotations** to send a price before work is agreed, to a client or to someone new. Quotations have their own numbers (QT-000001), a last valid day and a status: Draft, Sent, Accepted or Declined. An unanswered one shows as Expired after its last valid day.

**Create invoice** opens the quoted details as an invoice, where everything can still be changed. Someone new is added as a client at that point. A quotation becomes an invoice only once, and deleting that invoice makes the quotation available again. Quotations are never shown in the client portal.

### Billing projects

The **Projects** section groups the invoices and quotations of one event or job. It shows what was quoted, invoiced, received and is still due. The client sees the total, paid and due amounts of each project with bills on their Bills page, never its notes or quotations. Everything in a project belongs to one client, or to clients that are billed together. Deleting a project keeps its invoices.

Invoices in a project, or made from a quotation, do not count as the client's monthly invoice. These projects are separate from the production **Projects** page.

### GST invoices

People with Accounts access change all of this in **Accounts > Billing settings**.

- **Clients** holds the company each client is billed through: legal name, address, GSTIN, place of supply, items, discount, GST and payment terms. Clients that are billed together share one entry, and each of them can see its bills.
- **Organisation** holds the name, address, GSTIN, email, website and bank details printed on client bills. Vendor bills and campaign PDFs use the same name and address. It is stored in the database. Never add bank details or client GST details to this public repository.
- **Create monthly invoices** creates one invoice for each monthly client with the next numbers. A client already billed in that month is skipped.
- GST is charged after the discount: CGST and SGST in the same state, IGST for another state. The server works out every total.
- An issued bill keeps the details it was created with, even when billing details change later.
- **Import** reads a private JSON file of billing details and past invoices. Importing it again adds only what is missing.

The invoice PDF uses the Ubuntu font. Its licence is in `backend/src/fonts/LICENSE`.

## Existing records stored on the Mac

Stop the old CRM before running `npm run connect:atlas`. This one-time command copies and verifies existing local records before starting the Atlas-backed CRM. Record IDs are preserved, conflicts stop the copy, and sessions are excluded. Afterward, use `npm start` for normal operation and sign in again.

## Folder structure

- `frontend/` contains React pages, components and CSS.
- `backend/` contains the API, MongoDB models and private `.env`.
- `shared/` contains workflow stages, roles and record definitions.

## Content calendar

### Hand over finished content

Editors, designers and shoot staff select **Drop content** in the **Content box** beside the calendar. They choose the client, add a title and drop the files. With several files, the CRM asks how they should be posted:

- **Set of posts:** all files stay in one item that is scheduled, moved and marked as posted together.
- **Single posts:** each file becomes its own item with its own title and date.

Images, videos, audio and PDFs can be viewed or played in the CRM. A set is shown as a grid. Formats a browser cannot open use Drive's thumbnail when there is one.

Uploaded content is ready immediately. Files go to the Drive folder configured below and are downloaded through the CRM, so the person downloading does not need Drive access.

### Files from projects and tasks

When an editor or designer submits files on a project, the files also go to the content box under the project's name. Files from shoot, description and script stages are left out, and the person submitting can untick **Send to the content box**. If the project still has a stage with "review" or "approval" in its name, the content shows **Waiting for approval** and becomes ready when that stage is passed.

On a task, the assigned editor or designer selects **Send files**. They arrive under the task's name and are ready immediately, because tasks have no approval step. This applies to staff whose job title mentions editing, design, graphics, creative, motion or animation.

### Schedule and post

Staff whose job title contains "Social Media" or "SMM" see all ready content. They filter the box by client and drag content onto a date, or use its schedule button on a phone. They then add the description and choose platforms. Scheduled content can be dragged to another date or back to the box until part of it is posted.

They take an item, download its files, post it manually and mark each platform as posted. Once someone has taken an item, only they or a manager can schedule it or record posting. The CRM does not publish to social media.

### Automatic posting

Content that is ready and belongs to one client can go out by itself on Instagram, Facebook, YouTube, LinkedIn and X. Drop it on a date, choose the platforms, title, description and time, and select **Schedule** or **Post now**. A set can be one carousel or separate posts, each with its own title, description and time. Videos can have a cover from the video or from a picture. Platforms that are not connected stay on the calendar as a reminder to post by hand.

- The form shows a preview for each platform. **Instagram grid** shows the client's profile with the new posts numbered in the order they go out, the posts that are already scheduled and the newest posts on Instagram. The arrows under it change the order. Instagram's posts are read once every five minutes; pinned posts are not known to the CRM.
- **Social accounts** (admins and managers) lists the platforms, clients and connected accounts. Only admins can enter app keys. Keys and sign-ins are saved encrypted.
- **Clients > a client > Social profiles** sets the link and the account to post from for each platform. The calendar always uses the current choice, also for posts that are already scheduled. An account can belong to one client only.
- **Send a link** in a client's YouTube or Facebook profile creates a private link. The client signs in on Google's or Facebook's own page and the account is matched to them, without a CRM login. The Facebook link also connects the Page's Instagram account; a client who shares several Pages chooses one and the others are not saved. Clients without a role in the Meta app or its business portfolio can use the Facebook link only after Meta's App Review gives Advanced Access. YouTube links need the app keys of your own Google app. A link works once, for 7 days, and only the newest link works.
- The server checks for due posts every 20 seconds, so it must be running at the posting time. A post more than three hours late is not sent; it shows as **Not posted**.
- If a platform does not confirm a post, the CRM never sends it again by itself. It shows **Please check** and asks whether the post is there.
- Pictures are turned into JPEG for the platforms. Shapes that Instagram does not accept get a blurred border; nothing is cropped.

Each platform app needs this redirect address: `https://<your CRM address>/api/social/callback/` followed by `meta`, `google`, `linkedin` or `x`. The setup screen shows and copies it. The address comes from `APP_ORIGIN`, which must be the public HTTPS address because Instagram and Facebook download files from it.

Set `SOCIAL_KEY` to a long random value to encrypt the keys with it. Without it, the CRM uses `DRIVE_CLIENT_SECRET`, or else `MONGODB_URI`. If that value changes, enter the app keys and connect the accounts again.

The platforms also ask for public policy pages. The CRM serves them at `/about` (use this as the home page, because the sign-in page is refused), `/privacy`, `/terms` and `/data-deletion`; the text is in `backend/src/policies.js`.

Limits set by the platforms: YouTube keeps uploads private until Google has audited the app; LinkedIn company Pages need approval for the Community Management API; X charges for each post; Instagram accounts must be professional and linked to a Facebook Page.

### Access

Managers see everything. Other staff see the content they added and the content of their projects. People who only write scripts, and people with only HR or Accounts access, do not have the calendar. Creators can delete their own content while it is in the box; otherwise only an administrator can delete it. Only an administrator can give someone a social media job title; it cannot be chosen at sign-up.

Filter the calendar by a client to see its content. Managers can also set that client's monthly video and graphic targets there.

## Google Drive handoff files

If uploads stop, an admin sees the reason on every page, with a button to connect again. The server log has the answer from Google.

On a project you currently own, open **Submit your step → Handoff files**. Attach an existing Google Drive file or folder with a descriptive name, or choose or drop multiple files to start uploading automatically when Drive is configured. Write the handoff note and pass the step. The next owner sees the links in the project and receives an in-app notice while the CRM is open. The links stay in the project's activity history.

### Set up direct uploads

1. Open the dedicated `crm` folder in Drive. Copy the ID after `/folders/` in its URL. Give the editor and other assigned staff access in Drive. Check this with a staff Google account before using it for real footage.
2. In [Google Cloud Console](https://console.cloud.google.com/), enable the **Google Drive API**. Set up the OAuth consent screen for the company’s Drive account. Use an **Internal** OAuth app if your Google Workspace organisation supports it. For an External app in Testing, add the Drive account as a test user. Drive refresh tokens issued in Testing expire after seven days.
3. Publish the app under **Audience**, so its status is **In production**. An unverified app works for your own account after a warning from Google.
4. Create an OAuth client of type **Web application** and add `https://<your CRM>/api/drive/callback` as an authorised redirect URI.
5. Set `DRIVE_FOLDER_ID` on the server. Then open **Social accounts > Google Drive > Connect Google Drive** as an admin, enter the client ID and secret, and sign in with the account that owns the folder. The CRM tests the folder first, then saves the access encrypted. Without this connection it uses `DRIVE_CLIENT_ID`, `DRIVE_CLIENT_SECRET` and `DRIVE_REFRESH_TOKEN` from the server. Do not change `DRIVE_CLIENT_SECRET` or `SOCIAL_KEY` afterwards, because saved access is encrypted with them.

   Google still ends the access if someone removes the app from the Google account, a Workspace admin limits it, or it is not used for six months.

6. Restart the backend and refresh the CRM. As the current Shoot assignee, upload a small test clip, pass the step, and check that the next staff member can open the Drive link. Before using cloud hosting or a reverse proxy, verify it allows requests of at least 4 MiB on the Drive upload route.

Files upload in chunks to the configured folder and are named using the project, step, a unique reference, and the original filename. The CRM does not impose a per-file size or format cap. Drive limits and available storage still apply. A handoff can contain up to 25 files and links combined. For each file the progress bar shows the bytes acknowledged by Drive, with an estimated time remaining after the first confirmed chunk. Keep the page open while uploading. If a chunk is interrupted, click **Retry upload** to resume in the same page while the backend is still running. If you reload or the backend restarts, find completed files in Drive and attach their links or select the remaining files again. Removing an attachment from the handoff leaves the uploaded file in Drive. Drive permissions control who can open the links.

## Local upload test

Run `npm ci` and `npm run dev`, then open [the test page](http://127.0.0.1:5173/upload-test.html). It needs no login, API server, database or Google credentials. In a running development CRM, open a project with an active assignment and expand **Try the upload test (local only)** in the submission form. The test is not part of the production build.

Choose or drop files. Switch between assigned uploader, project member and no project access to try the UI. Both project roles can upload in the test. Live handoff submissions remain limited to authorized active workers. These roles are a simulation, not a security boundary. There is no network upload. The test reads one 4 MiB chunk at a time and estimates remaining local read time, not network time. It keeps file references until the page reloads or the component unmounts. The local test has no size, type or count cap. Use sample files only. Preview depends on the browser's support for the file format. Unsupported types remain downloadable.

For a future live integration, keep Drive credentials on the server. Do not authorize downloads using just a client-provided Drive URL. Record the uploaded file ID against the project and handoff on the server, then check current project membership and file ownership on every preview and download. Recent project summaries are not file grants. Keep the backing folder private and support byte ranges for media playback.
