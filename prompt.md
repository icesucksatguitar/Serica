# Serica: onboarding, sidebar, homepage and bug fixes

## Ground rules
- Read the relevant code before changing it. Find the root cause of each bug; don't patch symptoms.
- Reference files: `on.png` (onboarding design), `greetings.md` (greetings), `font.md` (greeting font). If any is missing, stop and ask.
- Work through the phases in order. Test each item in the running app, not just by reading code or building.
- Don't redesign or remove anything I haven't asked for.
- After each phase, report what changed, how you tested it, and anything not working or not verified. Never call something fixed if you haven't seen it work.

---

## Phase 1: Welcome and onboarding

### 1.1 Intro window ("Welcome to Serica")
- Make the window longer, at a 16:9 ratio.
- Background: flat `#FEF2EB`. Remove the gradient-like background.
- Text: **"A quieter window to the web"** in `#1A1614`.
- Button: `#000000`, no border, rectangular with a soft corner radius (not a pill), with a `#FFFFFF` right-pointing arrow.
- On click, the window flows smoothly into the onboarding window (no flash, jump or blank frame).

### 1.2 Rules for every onboarding screen
- Follow `on.png` strictly: layout, font, spacing, colors and the top progress bar.
- Progress bar color: `#8CB369`.
- The Next button is identical to the one in `on.png` on every screen: same color, same SVG enter icon, same text.

### 1.3 Screens, in order
1. **Welcome**
   - Heading: "Welcome to Serica"
   - Lighter subtext: "The browser that's open source, local-first, lightweight and bloat-free."
   - Question: "What should We call You?" with a text input.
2. **Import**
   - Heading: "{Name}, Bring Your Stuff Over", followed by the import options.
   - Detect **all** browsers installed on the computer. Detection currently misses some.
3. **Tabs**
   - Heading: "Tabs, As Per Your Taste" (not "Where should tabs live").
   - Two options only: tabs on the side, tabs on top.
   - Live preview of the selected option on the right, as in `on.png`.
4. **Color / theme**
   - Replace the current colors with a better palette.
   - Swatches are squares, not circles.
   - Add a custom color option with two modes:
     - **Solid:** color wheel with 1 handle and 1 strength slider.
     - **Gradient:** color wheel with 3 handles and 3 strength sliders, one per color.
   - Replace the current slider layout. Sliders have flat, straight, level tracks (no slope or wedge shape).
5. **Email**
   - Ask for an email address for newsletters and updates.
   - Include a Skip option.
   - Validate the address. Tell me where it will be stored or sent, and don't send it to any service I haven't approved.
6. **A few keys worth learning**
   - Remove the preview. The content uses the full onboarding screen.
   - The final button is "Start browsing".

### 1.4 After "Start browsing"
1. Go fullscreen.
2. Show "Welcome to Serica, {Name}" on a background of the color or gradient the user chose.
3. Open the homescreen.
4. Start a tutorial on how to use the browser.

---

## Phase 2: Sidebar (blocking)

**Do not start Phase 3 until the sidebar is fixed and tested 100%.**

### Bugs
- On websites, including Google Search, opening the sidebar flashes the whole screen, glitches, and then opens the sidebar **behind** the page. The browser feels clunky.
- The "Your Spaces" card appears in the center of the screen. It belongs inside the sidebar.
- That card shows dashes. Show dots instead.

### How to approach it
Many earlier attempts have failed, so don't repeat the same kind of patch.
1. Reproduce the bug and explain the root cause before writing a fix.
2. Check whether the web page is a native view layered above the app's UI. If so, `z-index` changes will never work.
3. If the current design can't work reliably, replace it with a different technique. Resizing the page view to make room, or giving the sidebar its own view above the page, are both acceptable.

### Done means
- No flash, flicker or layering problem on: homescreen, Google Search, YouTube (video playing) and several ordinary sites.
- Works with tabs on the side and on top, windowed and fullscreen, and after resizing.
- Survives repeated rapid opening and closing, tab switching, and opening while a page is still loading.
- "Your Spaces" stays inside the sidebar in all of the above.

If you can't verify any of these yourself, say which and tell me exactly how to test it. Then wait for my confirmation.

---

## Phase 3: Homepage
- Remove the right dock completely.
- Remove the snowfall animation and the snow building up on the search bar.
- Search bar: its text can't be selected (`user-select: none`), and it uses `cursor: pointer`. Clicking it and typing a search must still work.
- Greeting: pick one from `greetings.md` based on the time of day. Place it directly above the search bar, centered on it and in the middle of the screen, using the font in `font.md`.
- Date, day and clock: very bottom right.
- Number of trackers blocked (Serica Shields): bottom center.
- Pinning sites is done **only** through the sidebar.

---

## Phase 4: Bug fixes and polish

### Settings
- Make Settings fullscreen. Today it's a small window and scrolling outside it does nothing.
- Make it look polished and consistent:
  - Left-hand category buttons are all the same size, whatever the label length.
  - Option rows and controls follow one uniform layout and size.
- **Theme Studio** (opened from Space Palette) has no CSS. Style it properly and make it look really good.
- **Accent color:** redesign it. Clicking it opens a new window for picking colors.
- **Shortcuts creator:** reorganize it with uniform, equally sized elements.
- **About:** remove "Guided walkthrough" and "Restart tour". Add "View changelog", which opens the changelog page on serica.live.
- **Performance:** make the live browser activity chart larger, very detailed and attractive, using real data.
- **MCP:** remove the "what agents can do" section, which doesn't work.
- **Local models:** whenever the user opens this section, start Ollama / LM Studio if it isn't running. If it isn't installed or fails to start, say so clearly.

### Ask window
- Stop prompting the user to add Claude, ChatGPT and Gemini for Chrome.
- Instead, let the models in the Ask window read the current page, through skills, tools or passing page content to them.
- First tell me what is possible for each model and what it needs (API key, login, local model). If it can't be done, say so.
- Tell me what page data leaves the computer.

### Tabs on top
- Align the "+" button with the new tab.
- Add the option to create Spaces.
- Remove the Settings button on the right (it's already in the left dropdown). Keep only Ask on the right.

### Panels and overlays
- Only one can be open at a time: Downloads, History, Serica Shields and any similar panel. Opening one closes the other.
- Opening a new tab (including Ctrl+T) closes any open panel.

### Page loading
- Remove the loading screen shown in the middle when a site opens.
- This must **not** bring back the white flash or flicker.

### YouTube and new tabs
When a video is playing and the user opens a new tab:
- The video keeps playing (it currently pauses).
- The miniplayer appears (it currently doesn't).
- The miniplayer and tab highlighting point to the tab actually playing the video, not another tab such as the YouTube homepage.