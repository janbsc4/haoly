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

The repository is public and uploads can't be undone, so keep real accounts,
learner data, and secrets out of the proof. Leave merging to the user.

## A path that works

This is known to work here. Use something better if you find it.

- Serve the built site as `AGENTS.md` describes for visual QA.
- Script the flow with Playwright and its `recordVideo` option, pausing about a
  second between steps so a viewer can follow. Work in a temporary directory
  outside the repository, since ESLint also checks `tmp/`.
- Convert the video to MP4 (H.264, `yuv420p`) with `ffmpeg`, and extract a few
  frames to check it.
- Upload with `gh pr create --attach proof.mp4` (also on `gh pr edit`). Writing
  `![](./proof.mp4)` alone in its own paragraph of the body places the player there.
