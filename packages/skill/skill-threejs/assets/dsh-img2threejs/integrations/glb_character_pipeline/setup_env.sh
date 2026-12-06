#!/usr/bin/env bash
# Create a workspace-local virtual environment for the opt-in GLB character pipeline.
#
# numpy and Pillow are user-side dependencies: they are not bundled with dsh-img2threejs, and the
# skill directory is read-only, so the venv must live in the workspace (or anywhere outside the
# skill). Pass the venv path as the first argument; the default is
# "$PWD/.img2threejs/glb-pipeline-venv".
#
# Usage:
#   <skill-base>/integrations/glb_character_pipeline/setup_env.sh [venv-path]
#
# Then export the interpreter it prints as IMG2THREEJS_GLB_PIPELINE_PYTHON.
set -euo pipefail

PKG_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VENV="${1:-$PWD/.img2threejs/glb-pipeline-venv}"
PYTHON="${PYTHON:-python3}"

case "$VENV" in
  /*) ;;
  *) VENV="$PWD/$VENV" ;;
esac

case "$VENV/" in
  "$PKG_DIR"/*)
    echo "setup_env: refusing to create the venv inside the read-only skill directory ($PKG_DIR)." >&2
    echo "Pass a workspace path, e.g. \"\$PWD/.img2threejs/glb-pipeline-venv\"." >&2
    exit 2
    ;;
esac

if [ -e "$VENV" ] && [ ! -x "$VENV/bin/python" ]; then
  echo "setup_env: $VENV exists but has no bin/python; remove it or choose another path." >&2
  exit 2
fi

if [ ! -x "$VENV/bin/python" ]; then
  mkdir -p "$(dirname "$VENV")"
  "$PYTHON" -m venv "$VENV"
fi

"$VENV/bin/python" -m pip install --upgrade pip >/dev/null
"$VENV/bin/python" -m pip install --requirement "$PKG_DIR/requirements.txt"
"$VENV/bin/python" "$PKG_DIR/python/check_dependencies.py"

echo
echo "Use this interpreter:"
echo "  export IMG2THREEJS_GLB_PIPELINE_PYTHON=\"$VENV/bin/python\""
