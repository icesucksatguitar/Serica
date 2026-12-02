"""Records the left part of Serica's window while the sidebar is toggled, to
look for artifacts at the seam between the interface and the page.

GDI capture (PIL.ImageGrab) composes what DWM shows, including WebView2 and
video overlay planes, at ~35 frames/s here: about one display frame in four
on a 144 Hz panel. It catches anything that lasts more than ~30 ms; a single
bad frame can slip between samples.

usage: python seamcap.py <pid> <seconds> <outdir> [width]
Writes frame_<n>.png and frames.csv (n, epoch_ms) into outdir, then a
contact sheet (sheet_<k>.png, 24 frames each) for review.
"""
import csv
import ctypes
import ctypes.wintypes as wt
import os
import sys
import time

from PIL import Image, ImageGrab

user32 = ctypes.windll.user32
user32.SetProcessDPIAware()


def window_rect(pid: int):
    found = []

    @ctypes.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)
    def cb(hwnd, _):
        p = wt.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(p))
        if p.value == pid and user32.IsWindowVisible(hwnd):
            r = wt.RECT()
            user32.GetWindowRect(hwnd, ctypes.byref(r))
            if r.right - r.left > 400 and r.bottom - r.top > 300:
                found.append((r.left, r.top, r.right, r.bottom))
        return True

    user32.EnumWindows(cb, 0)
    return max(found, key=lambda r: (r[2] - r[0]) * (r[3] - r[1])) if found else None


def main():
    pid, seconds, out = int(sys.argv[1]), float(sys.argv[2]), sys.argv[3]
    width = int(sys.argv[4]) if len(sys.argv) > 4 else 640
    os.makedirs(out, exist_ok=True)
    rect = None
    for _ in range(100):
        rect = window_rect(pid)
        if rect:
            break
        time.sleep(0.05)
    if not rect:
        sys.exit("window not found")
    l, t, r, b = rect
    # Keep the pointer away from the left edge, which reveals the sidebar.
    user32.SetCursorPos(r - 40, (t + b) // 2)
    time.sleep(0.3)
    bbox = (l, t, min(r, l + width), b)
    frames = []
    end = time.perf_counter() + seconds
    while time.perf_counter() < end:
        frames.append((time.time() * 1000, ImageGrab.grab(bbox=bbox)))
    with open(os.path.join(out, "frames.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["n", "epoch_ms"])
        for i, (ts, im) in enumerate(frames):
            im.save(os.path.join(out, f"frame_{i:04d}.png"))
            w.writerow([i, round(ts, 1)])
    # Contact sheets: 6 x 4 thumbnails at half size.
    tw, th = (bbox[2] - bbox[0]) // 2, (bbox[3] - bbox[1]) // 2
    for k in range(0, len(frames), 24):
        sheet = Image.new("RGB", (tw * 6, th * 4), (255, 0, 255))
        for j, (_, im) in enumerate(frames[k : k + 24]):
            sheet.paste(im.resize((tw, th)), ((j % 6) * tw, (j // 6) * th))
        sheet.save(os.path.join(out, f"sheet_{k // 24:03d}.png"))
    print(f"{len(frames)} frames, {len(frames) / seconds:.1f}/s, bbox {bbox}")


if __name__ == "__main__":
    main()
