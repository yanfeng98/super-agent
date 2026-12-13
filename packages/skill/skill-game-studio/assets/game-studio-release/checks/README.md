# Packaged release check

`check_steam_build.py` validates a SteamPipe `app_build_<appid>.vdf`, every depot script it references,
and the content folders they upload. It is read-only Python 3.10+, vendored from
`gamedev-skills/awesome-gamedev-agent-skills` at commit `38c4a02` (Apache-2.0; licence under
`assets/implementation-kit/upstream/`). It never runs `steamcmd`, never opens the network, and never reads
Steam credentials.

Run `python3 check_steam_build.py <app-build.vdf> [--json] [--strict] [--max-issues N]`. Exit 0 means clean,
1 means findings, 2 means it could not inspect the script.
