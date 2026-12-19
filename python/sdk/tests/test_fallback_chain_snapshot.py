"""Project the recorded fallback-chain switch through the real Python SDK."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from deepseek_harness import DeepSeekHarness

ROOT = Path(__file__).resolve().parents[3]
CLI = ROOT / "apps" / "cli" / "lib" / "bin.js"
SCENARIO = ROOT / "snapshots" / "sdk" / "fallback-chain-switch"
LLM_REPLAY = ROOT / "packages" / "test-support" / "llm-replay"


def materialized_runtime_patch(tmp_path: Path) -> str:
    """Create a direct-CLI replay patch with absolute driver and replay package links."""
    link = tmp_path / "home" / "profiles" / "sdk" / "node_modules" / "@deepseek-ai" / "dsh-llm-replay"
    link.parent.mkdir(parents=True, exist_ok=True)
    if not link.exists():
        link.symlink_to(LLM_REPLAY, target_is_directory=True)
    driver = SCENARIO / "fallback-chain-driver.mjs"
    source = f"""- id: llm-deepseek
  disabled: true

- id: plugin-package-inventory-deepseek
  disabled: true

- id: session-title-llm
  disabled: true

- id: llm
  config:
    fallbackChains:
      - id: fast
        name: Fast chain
        retryLimit: 0
        entries:
          - provider: deepseek-official
            model: deepseek-v4-flash
          - provider: deepseek-official
            model: deepseek-v4-pro

- insert:
    - id: fallback-chain-driver
      name: {json.dumps(driver.as_uri())}
    - id: llm-replay
      name: '@deepseek-ai/dsh-llm-replay'
      config:
        providers:
          - id: deepseek-official
            name: DeepSeek
            models:
              - id: deepseek-v4-flash
                contextWindow: 1000000
              - id: deepseek-v4-pro
                contextWindow: 1000000
"""
    target = tmp_path / "fallback-chain-runtime.patch.yml"
    target.write_text(source, encoding="utf-8")
    return str(target)


@pytest.mark.skipif(not CLI.exists(), reason="requires the built dsh profile runtime")
def test_fallback_chain_snapshot(tmp_path: Path) -> None:
    patches = (materialized_runtime_patch(tmp_path),)
    with DeepSeekHarness(
        dsh_bin=str(CLI),
        dsh_home=str(tmp_path / "home"),
        cwd=str(tmp_path),
        profile="sdk",
        patches=patches,
        provider="deepseek-official",
        model="deepseek-v4-flash",
        env={
            "DSH_TELEMETRY_DISABLED": "1",
            "DSH_SNAPSHOT": "replay",
            "DSH_SNAPSHOT_FILE": str(SCENARIO / "session.v4.jsonl"),
            "DSH_SNAPSHOT_OVERRIDE": str(SCENARIO / "replay.override.json"),
            "DSH_SNAPSHOT_PROVIDER": "deepseek-official",
            "DSH_SNAPSHOT_MODEL": "deepseek-v4-flash",
        },
    ) as harness:
        result = harness.run(
            "Answer with one sentence after the fallback entry takes over.",
            session_id="sdk-fallback-chain",
            time_zone="UTC",
        )
    switch = next(event for event in result.events if event["type"] == "model/fallback-switch")
    notice = next(
        event for event in result.events
        if event["type"] == "user/message" and event["data"]["source"]["kind"] == "model-fallback"
    )
    ending = next(event for event in reversed(result.events) if event["type"] == "turn/end")
    actual = {
        "final_response": result.final_response,
        "finish_reason": result.finish_reason,
        "reason": ending["data"]["reason"],
        "switch": switch["data"],
        "notice": notice["data"]["source"],
        "notice_text": notice["data"]["content"][0]["text"],
    }
    expected = Path(__file__).with_name("expected") / "fallback-chain-switch.json"
    assert actual == json.loads(expected.read_text(encoding="utf-8"))
