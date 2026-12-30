# litra-desktop

Read `CLAUDE.md` first: it covers the widget, its checks and the defects already found.

## Code Review Rules

### The light must show its true state

- Every call to the `litra` command goes through `shell.run()`. Treat one that bypasses it as P1: a read that overlaps a write returns the wrong power state.
- Commands and reads keep their timeout, so one that hangs cannot block the widget.

### Dependency updates

- For a major update, or a minor one below 1.0, read the release notes of every version in between and check each place the project uses it.
- For an update to a GitHub Action, compare the inputs and outputs the files in `.github/` use with the new version, and check whether it needs another runner, Node version or token permission. Actions stay pinned to a full commit hash with the version in a comment.
