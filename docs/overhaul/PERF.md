# Performance

## How to measure

Build a probe binary with the isolated test identity (never touches the real profile; see DECISIONS.md D7):

```sh
cd rust
npm run build
cd src-tauri
TAURI_CONFIG='{"identifier":"com.serica.browser.test","productName":"Serica Test"}' cargo build --release --features custom-protocol
cd ..
npm run perf             # timings, memory, CPU, frames  -> docs/overhaul/perf/latest.json
npm run perf:artifacts   # sidebar seam capture          -> docs/overhaul/perf/artifacts/
```

Both scripts wipe `%APPDATA%\com.serica.browser.test` and `%LOCALAPPDATA%\com.serica.browser.test` first. They need the network (real sites) and an unobstructed screen: the artifact probe moves the pointer onto the test window and records it.

## Baseline: 0.5.9 (`2f9cf4c`)

The table is in [AUDIT.md §9](AUDIT.md#9-performance-baseline-results); raw data is in [`perf/baseline-0.5.9.json`](perf/baseline-0.5.9.json). Where it stands against the brief's targets:

| Metric | Baseline | Target | Gap |
|---|---|---|---|
| Cold start → first paint | ~570 ms | < 400 ms | −170 ms |
| Cold start → new tab typable | no field to type in (rendered at ~620 ms) | < 700 ms | new homescreen (Item 2) |
| Ctrl+T → bar focused | 36–57 ms | < 50 ms | worst case over |
| Tab switch → visible | median 72 ms, worst 133 ms | < 50 ms | over |
| Long tasks during interaction | one of ~56 ms (Settings open) | 0 over 50 ms | 1 |
| Idle CPU, 10 tabs | 2.6% of machine (pages included) | < 1% (browser's own) | needs the in-app split |
| Dropped interface frames | 3 / 8 / 10 (sidebar / Settings / tab switch) | 0 | over |

## After

Filled in at the end of Phase 7 with the same scripts on the same machine.
