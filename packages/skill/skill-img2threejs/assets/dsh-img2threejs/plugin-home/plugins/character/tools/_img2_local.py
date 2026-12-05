"""Locate the img2 core that ships beside this packaged plugin.

The upstream harness writes this file into a linked checkout with an absolute path to its own
`harness/` directory. This copy lives inside the dsh-img2threejs skill instead, so it derives the
packaged home from its own location; `plugin-home/harness/img2_core` is the same core the upstream
harness would install.
"""

from pathlib import Path

CORE = str(Path(__file__).resolve().parents[3] / "harness")
