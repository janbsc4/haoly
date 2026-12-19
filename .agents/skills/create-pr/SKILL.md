---
name: create-pr
description: Open a pull request that explains what changed and why, with proof the change works, ideally a screen recording. Use whenever the user asks for a PR in any wording ("create a PR", "open a pull request", "PR this", "put this up for review"), including when the PR is only the last step of a larger task, and when updating an existing PR.
---

# Create PR

The goal: a reviewer understands the change and believes it works without
checking out the branch.

## What the PR needs

- **What and why.** What is different now, the reason for it, and anything a
  reviewer should know: what was checked, what was not, steps after merging. If
  you don't know the why, ask.
- **Proof.** Show the feature working, embedded in the PR. Prefer a short screen
  recording; use screenshots when nothing moves, and real output when there is
  nothing to see. For a bug fix, show before and after. Passing tests are not
  proof on their own.

Look at the proof yourself before posting it: it should clearly show the new
behavior, from the code in the PR. If you can't capture any, say why in the PR.

The repository is public and committed files stay in git history, so keep
real accounts, learner data, and secrets out of the proof. Leave merging to
the user.

## A path that works

This is known to work here. Use something better if you find it.

- Serve the built site as `AGENTS.md` describes for visual QA.
- Script the flow with Playwright and its `recordVideo` option, pausing about a
  second between steps so a viewer can follow. Work in a temporary directory
  outside the repository, since ESLint also checks `tmp/`.
- Convert the video to MP4 (H.264, `yuv420p`) with `ffmpeg`, and extract a few
  frames to check it.
- Commit the proof to the PR branch under `pr-evidence/pr-<number>/` (see
  `pr-evidence/README.md`); open the PR first if you need its number. GitHub's
  API can't upload PR attachments, which is why the files go in the repository.
- Link each file at the commit that added it, so the link survives when the
  folder is emptied: `https://github.com/janbsc4/haoly/raw/<sha>/pr-evidence/pr-<number>/<file>`.
  Screenshots and GIFs render inline as `![what it shows](<link>)`; GitHub won't
  play a committed MP4 inline, so link it as `[Recording](<link>)` and put a GIF
  or a key frame next to it.
