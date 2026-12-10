"""Checks a b2-sidebar-open.mjs capture: every settled open frame must match
the first settled open frame, and every settled closed frame the first closed
one, over the sidebar and the page edge beside it (nothing left behind, no
ghost). Prints the worst difference per state; exits 1 past the threshold.
usage: python b2-check.py <cap.mkv> <n> [threshold]"""
import subprocess
import sys

import numpy as np

path, n = sys.argv[1], int(sys.argv[2])
limit = float(sys.argv[3]) if len(sys.argv) > 3 else 2.0
probe = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height", "-of", "csv=p=0", path], capture_output=True, text=True, check=True)
w, h = map(int, probe.stdout.strip().split(","))
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True, check=True).stdout
frames = np.frombuffer(raw, np.uint8).reshape(-1, h, w).astype(np.int16)
# Settled = no change from the previous frame across the region; runs of those
# alternate open / closed. The region skips the top 60px (the top bar fades).
region = frames[:, 60:, : min(w, 420)]
still = np.abs(np.diff(region, axis=0)).mean(axis=(1, 2)) < 0.2
runs, start = [], None
for i, s in enumerate(still):
    if s and start is None:
        start = i
    if not s and start is not None:
        if i - start >= 10:
            runs.append((start, i))
        start = None
if start is not None and len(still) - start >= 10:
    runs.append((start, len(still)))
mids = [region[(a + b) // 2] for a, b in runs]
# Sidebar shown <=> the left column is dark sidebar, not page: tell the two
# states apart by clustering on the first and the most different settled frame.
ref_a = mids[0]
far = max(range(len(mids)), key=lambda k: np.abs(mids[k] - ref_a).mean())
ref_b = mids[far]
worst = {"a": 0.0, "b": 0.0}
count = {"a": 0, "b": 0}
for m in mids:
    da, db = np.abs(m - ref_a).mean(), np.abs(m - ref_b).mean()
    k = "a" if da <= db else "b"
    count[k] += 1
    worst[k] = max(worst[k], min(da, db))
print(f"settled runs {len(runs)} (expected about {2 * n + 1}); state A x{count['a']} worst diff {worst['a']:.2f}; state B x{count['b']} worst diff {worst['b']:.2f}")
sys.exit(0 if max(worst.values()) <= limit and len(runs) >= 2 * n else 1)
