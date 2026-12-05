# Skysay docs: rules for agents

## Customer guides

Follow the [writing conventions for customer guides](README.md#writing-customer-guides) when editing public documentation.

## Do not edit the release log in a feature pull request

- A feature pull request never changes `content/docs/changelog.mdx`. The
  release agent writes the release log at release.
- Put the proposed entry in the pull request description, under a heading
  named exactly `Release log entry`. Use the `###` title and bullet format,
  without a date heading.
- `gh pr create --body-file` does not show the pull request template, so type
  the `Release log entry` heading into the body yourself. If the change needs
  no entry, write `none` and the reason under the heading.
- The "Release log rule" CI check refuses a pull request that changes the
  release log together with any file outside the release log.

The entry format and the files a release-log pull request may change are in
the README, section
[Release log entry format](README.md#release-log-entry-format).
