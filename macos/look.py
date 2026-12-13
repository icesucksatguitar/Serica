#!/usr/bin/env python3
"""Drives the test copy through its main screens and saves pictures of them.

    python3 build_mac.py --test --automation --no-launch && python3 look.py out/

Uses the test copy's own profile, which it empties first. Fails when the app
stops answering or a check below doesn't hold; the pictures are for a person.
"""
import json, os, pathlib, shutil, subprocess, sys, time, urllib.request

HERE = pathlib.Path(__file__).resolve().parent
PROFILE = pathlib.Path.home() / "Library/Application Support/com.serica.browser.test"
OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "look").resolve()
PAGE = "https://en.wikipedia.org/wiki/Silk"
failed = []


def call(**cmd):
    req = urllib.request.Request("http://127.0.0.1:7599", json.dumps(cmd).encode(), {"Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(req, timeout=40).read())


def ui(js):
    r = call(op="eval-ui", js=js)
    if "error" in r:
        print("  ui error:", js[:90], r)
    return r.get("value")


def page(js):
    return call(op="eval-tab", js=js).get("value")


def shot(name, wait=1.6):
    time.sleep(wait)
    r = call(op="snapshot", path=str(OUT / f"{name}.png"))
    print(f"shot {name}", r if "error" in r else "")


def check(name, ok, detail=""):
    print("ok  " if ok else "FAIL", name, detail)
    if not ok:
        failed.append(name)


def settings(**patch):
    ui(f"await window.serica.updateSettings({json.dumps(patch)})")
    time.sleep(0.8)


def lights_hidden():
    return all(b["hidden"] for b in call(op="window")["trafficLights"])


def key(k, *mods):
    call(op="key", key=k, mods=list(mods))
    time.sleep(0.6)


def home():
    return ui("const r = document.querySelector('.home-search')?.getBoundingClientRect(); return r && [r.x, r.y, r.width].map(Math.round)")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    shutil.rmtree(PROFILE, ignore_errors=True)
    PROFILE.mkdir(parents=True)
    (PROFILE / "settings.json").write_text(json.dumps({"setupVersion": 3, "onboardingCompleted": True, "introVersion": "99.0.0", "userName": "Sam"}))
    exe = next((HERE / "release/test/Serica Test.app/Contents/MacOS").iterdir())
    log = open(OUT / "app.log", "w")
    app = subprocess.Popen([str(exe)], stdout=log, stderr=subprocess.STDOUT, env={**os.environ, "SERICA_AUTOMATION_PORT": "7599", "SERICA_TEST_MUTE": "1", "RUST_BACKTRACE": "1"})
    try:
        for _ in range(60):
            time.sleep(1)
            try:
                if ui("return !!document.querySelector('.home-root')"):
                    break
            except OSError:
                pass
        call(op="unocclude")
        print(json.dumps(call(op="window"), indent=1))

        # ---- new tab, in every sidebar state
        check("the interface knows it is on a Mac", ui("return document.documentElement.dataset.platform") == "mac")
        shot("01-new-tab", 4)
        places = [home()]
        settings(sidebarExpanded=False)
        shot("02-new-tab-rail")
        places.append(home())
        settings(sidebarExpanded=True)
        places.append(home())
        check("the new tab doesn't move with the sidebar", places[0] is not None and len({tuple(p or ()) for p in places}) == 1, places)
        nav = ui("return Math.round(document.querySelector('.macos-window-controls-cluster').getBoundingClientRect().x)")
        check("the top bar starts clear of the traffic lights", (nav or 0) >= 68, nav)
        check("no drawn window buttons", ui("return !document.querySelector('.wctl')"))
        check("shortcuts in the Mac's form", "⌘" in (ui("return document.querySelector('.topbar-new-tab-btn')?.title") or ""))

        # ---- a page
        ui(f"await window.serica.createTab({json.dumps(PAGE)})")
        time.sleep(8)
        call(op="unocclude")
        shot("03-page")
        check("the page loaded", "Silk" in (page("return document.title") or ""))
        r = call(op="mouse", kind="right", x=800, y=500)
        shot("04-page-menu")
        check("right-click opens Serica's menu", ui("return document.querySelectorAll('[role=menuitem]').length") > 2, r)
        ui("document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
        call(op="focus", target="tab")
        key("f", "cmd")
        shot("05-find")
        key("escape")
        call(op="focus", target="tab")
        key("l", "cmd")
        shot("06-address")
        key("escape")

        # ---- top bar modes
        settings(topBarMode="slim")
        shot("07-slim")
        settings(topBarMode="hidden")
        shot("08-hidden-bar-sidebar")
        settings(sidebarExpanded=False)
        shot("09-hidden-bar-rail")
        check("the traffic lights hide with the top bar", lights_hidden())
        settings(topBarMode="full", sidebarExpanded=True)
        check("...and come back with it", not lights_hidden())
        settings(tabLayout="top")
        shot("10-top-tabs")
        settings(tabLayout="sidebar", sidebarPosition="right")
        shot("11-sidebar-right")
        settings(sidebarPosition="left")

        # ---- sheets over the page
        for i, section in enumerate(["general", "appearance", "privacy", "shortcuts", "about"]):
            ui(f"window.dispatchEvent(new CustomEvent('serica:open-settings', {{ detail: '{section}' }}))")
            shot(f"12-settings-{i}-{section}", 2.5)
        ui("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))")
        for name, event in [("history", "serica:open-history"), ("shields", "serica:open-shields"), ("ask", "serica:open-mcp"), ("extensions", "serica:open-extensions")]:
            ui(f"window.dispatchEvent(new CustomEvent('{event}'))")
            shot(f"13-{name}", 2.5)
            ui("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
            time.sleep(0.6)

        # ---- keys, with the page focused
        tabs = "return (await window.serica.getState()).tabs.length"
        call(op="focus", target="tab")
        before = ui(tabs)
        key("w", "cmd")
        time.sleep(1)
        check("⌘W in a page closes its tab", ui(tabs) == before - 1, (before, ui(tabs)))
        key("t", "cmd", "shift")
        time.sleep(4)
        check("⇧⌘T brings it back", ui(tabs) == before, ui(tabs))

        # ---- a tab in a window of its own
        ui("const s = await window.serica.getState(); await window.serica.detachTab(s.activeTabId ?? s.tabs.at(-1).id)")
        time.sleep(3)
        subprocess.run(["screencapture", "-x", str(OUT / "14-own-window-screen.png")])
        shot("15-main-after", 0.5)
        check("still running", app.poll() is None, app.poll())
    except Exception as e:  # the app went away, or stopped answering
        check("finished the tour", False, f"{type(e).__name__}: {e} (exit code {app.poll()})")
    finally:
        app.terminate()
    print(f"\n{len(failed)} failed: {failed}" if failed else "\nall checks hold")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
