# Packaged design check

`check_docs.py` validates a game docs folder: the GDD, its feature index, and each
`features/<slug>/` folder. It is read-only Python 3.10+, vendored from
`gamedev-skills/awesome-gamedev-agent-skills` at commit `38c4a02` (Apache-2.0; licence under
`assets/implementation-kit/upstream/`).

Run `python3 check_docs.py <docs-dir> [--gdd FILE] [--json] [--strict] [--max-issues N]`. Exit 0 means
clean, 1 means findings, 2 means it could not inspect the folder.
