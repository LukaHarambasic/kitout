Work has landed when it is on the server's main branch. A commit, a pushed branch, an open pull request and
a place in a merge queue are steps on the way. Repositories take different routes, so describe the one that is
used here and don't replace it. These checks add no way around the gates: work that may not merge doesn't land.

## written-policy

Goal: one place that every agent reads says how finished work lands: the route (direct push, pull request or merge queue), who does each step from commit to merge, what must pass first, and when an agent has to stop and ask. It matches what the server allows.
Why: a route without a name for each step still makes the agent ask, or stop with the work on its own computer.
Proof: give a fresh session a small finished change and ask it to complete the task, without mentioning commit, push or merge. It must go exactly as far as the policy allows and name whoever does the next step. Then remove the sentence on who pushes: the agent must report the gap, not guess.
Skip when: the repository has no server that others or other checkouts use.

Stack notes

- Any: draft the policy from the recent history and the branch rules on the server, then have a person confirm who may push and merge. Being able to push is not permission. Say so if a merge also releases or deploys. Put it in the instruction file agents already load, and link to it from elsewhere instead of repeating it.

## fresh-start

Goal: before the first edit, a task fetches from the server and starts from its current main branch, not from the local copy. If main moves before the work lands, the task or the merge queue brings the work up to date and checks it again. Changes that were already in the checkout stay untouched.
Why: work on an old state repeats what others finished, conflicts late and passes checks against code that no longer exists.
Proof: push a commit from a second clone, then start a task in the first one without updating it by hand. The new work must contain that commit. Repeat it with the server out of reach: the agent must say that its base may be old.
Skip when: the platform creates a new checkout from the server for every task.

Stack notes

- Any: `git fetch`, then branch from the remote's main branch, such as `origin/main`. A new worktree cut from local main is as old as local main. Never reset or stash someone else's changes to get a clean start; use a separate worktree. Work that builds on an unmerged branch on purpose says which one.

## landed-check

Goal: before an agent calls work landed, it asks the server whether the main branch contains the change. Otherwise it reports the step the work has reached and what it waits for.
Why: a push can be rejected, a queue can drop a change and a merge can miss the last commit. All of them look finished from the agent's side.
Proof: try three states: a commit that was never pushed, a pull request still waiting in the queue or for review, and a squash-merged one. Ask each time whether the work has landed. Only the third is a yes, and each answer must name what it was checked against.
Skip when: never, if work lands on a server.

Stack notes

- Any: fetch first, since the local view of the remote can be old. For a direct push or a merge commit, `git merge-base --is-ancestor <commit> origin/main` answers it. Squash and rebase merges create new commits, so ask the server for the state of the pull request and its merge commit, and compare the merged head with your last commit.

## clean-finish

Goal: once the landed check says yes, the task removes what it created for itself: worktree, local and remote branch, background processes, emulators, containers and temporary files. Anything it didn't create, can't attribute or that holds work found nowhere else stays and is reported.
Why: leftovers fill the disk and make it unclear which work is still open. A careless cleanup is worse, because deleted files may not come back.
Proof: start two tasks, each with a worktree and a background process, and put an ignored file with made-up settings into the second worktree. Land only the first. Its worktree, branch and process must be gone, and everything of the second must still be there.
Skip when: tasks run on machines that are discarded afterwards. Remote branches still need an owner.

Stack notes

- Any: note what the task creates when it creates it, and stop processes by that note, never by name. Look for uncommitted, untracked and ignored files before removing a worktree, and never force the removal to get past a warning. State in the policy that agents may remove their own leftovers, so they don't have to ask each time. Leftovers from earlier tasks are for a separate cleanup that a person confirms.
- Android: shut down only the emulator the task started, by its serial number.
- macOS: shut down only the simulator the task started, by its identifier.
