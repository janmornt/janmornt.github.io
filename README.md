# janmornt.github.io

[Portfolio](https://janmornt.github.io/) · [Blog](https://janmornt.github.io/blog/)

## Run the blog editor

Install Git and Node.js 22 or newer. On a new computer, run

```sh
git clone https://github.com/janmornt/janmornt.github.io.git
cd janmornt.github.io
npm ci
npm start
```

Open [Blog studio](http://127.0.0.1:4321/admin/) to write or [the local site](http://127.0.0.1:4321/) to browse. Leave the terminal running. Press Ctrl+C there to stop the server. On Windows you can also double-click **Start blog.cmd** in the cloned folder.

## Write and publish

1. Choose **New post** or **Edit**. A new post gets a URL based on its title. You can edit the URL until the post goes live. An existing post keeps its original address.
2. Write in Markdown. Select text and use the toolbar to format it. The image button accepts PNG, JPEG, GIF and WebP files up to 8 MiB. Replace the highlighted image description with useful alt text.
3. **Save draft** or Ctrl+S saves on this device. Use **Preview** to see the article and **Write** to continue editing.
4. **Publish** shows the destination before pushing. Confirm to publish now. The post date controls display and order, with the newest three posts on the homepage. It does not schedule a release.
5. Check [Pages deployments](https://github.com/janmornt/janmornt.github.io/actions) if the public site is still updating. Deleting a published post also pushes a commit. Git retains earlier versions and previously published images.

## Use another computer

In an existing clone, stop the server and run the following before editing.

```sh
git pull --ff-only
npm ci
npm start
```

Anyone can edit their own clone. Publishing requires GitHub write access to this repository. Git uses your local credentials. On a new machine, configure your Git name and email (use your GitHub no-reply email for privacy), then run `git push --dry-run origin main` to sign in and check access.

Publishing requires a clean, up-to-date `main` branch. If another device published first, save a local draft, pull as above, then reload the editor. If that same article changed, copy your edits before discarding the stale draft and applying them to the new version.

## What stays local

- The local server listens only on `127.0.0.1`. Only run it on a trusted machine. People using your signed-in session can use it. GitHub Pages serves the static website and has no editor API.
- Drafts and local image uploads live under `.blog-admin/local/`, which Git ignores. They stay in the current clone. Back them up before removing it.
- The repository is public. Publishing adds the Markdown in `.blog-admin/posts/`, the generated HTML, and images referenced by the post. Remove private notes from the Markdown and sensitive image metadata before publishing.
- The editor uses the existing HTML as its template. Use the editor for article updates so that the Markdown, article page and both listings stay consistent.
- GitHub Pages builds the root of `main`. Keep `_config.yml` so the build includes `_astro/` and excludes the local tools. Adding `.nojekyll` would bypass those exclusions.

Run `npm test` to check rendering, the local API and Git publishing against isolated temporary repositories.
