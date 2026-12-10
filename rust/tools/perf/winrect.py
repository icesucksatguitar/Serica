"""Prints a process's main window rectangle in logical (96 dpi) screen pixels,
as DPI-unaware tools such as ffmpeg's gdigrab see the screen: x y w h.
usage: python winrect.py <pid>"""
import ctypes
import ctypes.wintypes as wt
import sys

from shot import main_window

user32 = ctypes.windll.user32
found = main_window(int(sys.argv[1]))
if not found:
    sys.exit("window not found")
r = wt.RECT()
user32.GetWindowRect(found[0], ctypes.byref(r))
k = 96 / user32.GetDpiForWindow(found[0])
x, y = max(0, r.left), max(0, r.top)
print(round(x * k), round(y * k), round((r.right - x) * k), round((r.bottom - y) * k))
