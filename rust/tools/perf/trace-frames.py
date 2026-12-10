"""Frame outcomes from a DevTools Performance trace (.json or .json.gz), as the
Performance panel's Frames track counts them (PipelineReporter), over the
frames that had an animation running (compositor or main thread):
shown (all or partially updated) and dropped, plus the frame times, i.e. the
intervals between shown frames inside an animation.
usage: python trace-frames.py <trace> [<trace> ...]"""
import collections
import gzip
import json
import os
import sys


def load(path):
    opener = gzip.open if path.endswith(".gz") else open
    with opener(path, "rt", encoding="utf-8") as f:
        return json.load(f)["traceEvents"]


for path in sys.argv[1:]:
    states = collections.Counter()
    shown_ts = []
    for e in load(path):
        if e.get("name") != "PipelineReporter" or e.get("ph") != "b":
            continue
        r = e.get("args", {}).get("frame_reporter", {})
        if not (r.get("has_compositor_animation") or r.get("has_main_animation")):
            continue
        state = r.get("state", "?")
        if state == "STATE_DROPPED" and not r.get("affects_smoothness", True):
            continue
        states[state] += 1
        if state in ("STATE_PRESENTED_ALL", "STATE_PRESENTED_PARTIAL"):
            shown_ts.append(e["ts"])
    shown_ts.sort()
    # Intervals between shown frames, within one animation (a gap over 100 ms
    # is the pause between two animations, not a frame).
    iv = sorted(b - a for a, b in zip(shown_ts, shown_ts[1:]) if b - a < 100_000)
    pct = lambda p: iv[min(len(iv) - 1, int(len(iv) * p))] / 1000 if iv else 0
    print(
        f"{os.path.basename(path)}: shown {states['STATE_PRESENTED_ALL'] + states['STATE_PRESENTED_PARTIAL']}"
        f" (partial {states['STATE_PRESENTED_PARTIAL']}), dropped {states['STATE_DROPPED']};"
        f" frame time median {pct(0.5):.1f} ms, p95 {pct(0.95):.1f} ms, max {(iv[-1] / 1000 if iv else 0):.1f} ms"
    )
