# Set up on Android

Everything runs in Chrome and the Claude app. You do not need a computer, Termux or the Blender app.

## A. Turn it on (once, about 5 minutes)

1. Open the pull request in Chrome, signed in to GitHub. Tap **Merge pull request**, then **Confirm merge**.
2. Wait about 2 minutes, then open <https://cyrelreal15.github.io/automatic-3d-animation/studio.html>.
3. In Chrome tap **⋮**, then **Add to Home screen**. Now it opens like an app.

If GitHub says workflows are turned off, open the **Actions** tab and tap the green button to allow them.

## B. Make a video

1. Open the studio and tap **Projects**. Write the topic, length and language, tap **Copy request for Claude**, and paste Claude's script into the **Script** tab. Or write your own.
2. Use **Cast** to change people and **Review** to see what is weak. In **Film**, choose a quality: **Draft** to test, **Standard** for Shorts, **Long** for films over 3 minutes.
3. Tap **Make the video**. GitHub opens with the story filled in. Tap **Create**.
4. You can close the phone. The cloud keeps working.
5. When it is done, the video is under **Finished videos** in the **Film** tab, and GitHub posts a link on the page from step 3.

You get two videos: the full one, with captions and soft music, and a **clean** one with neither, ready for CapCut. The release page also has subtitles (`.srt`) and a thumbnail.

## C. Add your own voices

Your recordings always come first.

Add the voices first, then the story. Saving never starts a video by itself.

1. Number the spoken lines from top to bottom: 01, 02, 03. Narrator lines count. Skip lines that start with `*`.
2. Make each voice and name the files `01.mp3`, `02.mp3` and so on.
3. On GitHub tap **Add file**, **Create new file**. Name it `stories/voices/my-story/readme.txt`, type anything, and tap **Commit changes**. This makes the folder.
4. Open that folder, tap **Add file**, **Upload files**, choose your recordings, and commit.
5. Go back to the main page, tap **Add file**, **Create new file**, and name it `stories/my-story.txt`. Paste the story and commit.
6. Open **Actions**, **Make video**, **Run workflow**, type `stories/my-story.txt`, and tap **Run workflow**. Filming starts.

The two names must match: `my-story.txt` uses the voices in `voices/my-story`.

If you change the recordings later, do step 6 again.

The mouths and the length of every shot follow your recordings.

**Free voices.** English stories get free voices automatically, with no account. For Filipino, use your own recordings or ElevenLabs.

**ElevenLabs voices (optional).** Open **Settings**, **Secrets and variables**, **Actions**, **New repository secret**. Name it `ELEVENLABS_API_KEY` and paste your key. Missing lines are then made with your ElevenLabs credits, up to 2,500 characters a video.

## D. Ask Claude to do it

In the Claude app, with GitHub connected, write: *"Write a 45 second Filipino story about a father's old shoes, save it in cyrelreal15/automatic-3d-animation, and make the video."* Claude reads the rules in this repository, shows you the story, and films it after you say yes. Saving a story never starts a video by itself.

## E. Claude connector (optional)

This gives every Claude chat its own buttons for the studio. It needs a free Cloudflare account.

1. **GitHub token.** Open <https://github.com/settings/personal-access-tokens/new>. Choose **Only select repositories** and pick `automatic-3d-animation`. Under permissions set **Issues: Read and write**, **Actions: Read-only**, **Contents: Read-only**. Copy the token.
2. **Cloudflare.** Open <https://dash.cloudflare.com>, then **Workers & Pages**, **Create application**, **Import a repository**. Pick this repository, keep the name `kuwento-studio`, and tap **Save and Deploy**.
3. In the Worker open **Settings**, **Variables & Secrets**. Add two secrets: `GITHUB_TOKEN` (the token) and `STUDIO_KEY` (a long password you invent, 16 characters or more).
4. **Claude.** In Chrome open <https://claude.ai/customize/connectors>. Tap **Add**, **Add custom connector**. Paste your Worker address with `/mcp` at the end. Choose **API key**, paste your `STUDIO_KEY`, and send it as **Authorization: Bearer**.

Never paste the token or the key into a chat. If one leaks, delete the token on GitHub and change the key in Cloudflare.

## If something goes wrong

| What you see | What to do |
|---|---|
| Red text under the story | It names the line. Fix that line. The preview follows by itself. |
| Preview is slow | Tap through the slider instead of playing. The final video is not affected. |
| "The video stopped before it was finished" | Open the link and tap **Re-run failed jobs**. Finished parts are kept. |
| Nothing starts after **Create** | The title must begin with `[render]`, and you must be signed in as the repository owner. |
| Connector says 401 | The key in Claude and `STUDIO_KEY` in Cloudflare are different. |
