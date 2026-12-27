# Sand Maw — optional SM069 GPU diagnostic (experimental)
 
This **voluntary, standalone diagnostic** is not a gameplay update and is not linked automatically from the game. It compares a recovered static-terrain fragment candidate against the original scene in a frozen same-context A/B workload. It does not change public V9.2 gameplay, graphics settings, camera or default assets. It cannot be used as a real-time FPS benchmark, hardware attestation or proof of a speedup.
 
## Run voluntarily and protect your privacy
 
1. Open the optional diagnostic page, keeping this tab visible and the browser under your control. Nothing starts until you click **开始诊断**. The bounded target is about four minutes; stop sooner if the system gets hot, slow or unusable. Use **停止**, or close the tab. A suspended browser may pause its own timers.
2. Unknown/software renderer, unavailable/disjoint timer, context loss, failed calibration/parity, cancellation, timeout or unstable retained programs reports an inconclusive/failed result. It does not automatically retry.
3. Only click **下载本地 JSON** if you want a local report. The file may contain **browser-reported GPU renderer/vendor**, framebuffer size, MSAA, scene counts and timing information. These are not independently attested hardware properties. No account identifiers, full user-agent string, page URL or cookies are included in the report. There is no diagnostic telemetry, network upload, automatic Issue filing or automatic posting.
4. Before optionally sharing the JSON, open it and inspect or redact renderer/vendor and any other details you do not want public. Attaching a file to a [public GitHub Issue](https://github.com/xiangbianpangde/sand-maw/issues) is entirely voluntary. Do not attach personal information or credentials. A redacted report may be less useful for hardware comparisons; that is okay.
 
## Reproduce the standalone build
 
The pinned game source is public V9.2 commit `8f5df541ff8af730c1ed25035bce1305cb007d7f`, tree `ddafcd06e2c3a40a88f5fb2ba1a42615094e2bb0`. The standalone program is lab.js, bounded-raf.mjs, index.html and the narrowly scoped SM057-static-fragment.patch/stage.py. The **benchmark-only** material swap is never attached to the normal game entry point. Do not apply SM057 to the ordinary game.
 
Copy this diagnostic directory as a sibling of a fresh clone named `sand-maw-v92-public`; do not run stage.py from the default game's repository root. Check out the pinned commit in that sibling clone and install its exact dependencies using its package lock. From the copied diagnostic directory:
 
```sh
ln -s ../sand-maw-v92-public/node_modules node_modules
python3 stage.py
node --test bounded-raf.test.mjs
./node_modules/.bin/vite build
```
 
The output dist/ is a standalone static site with relative assets. Serve the directory using a local static HTTP server for normal browser verification. For the optional hosted version, these same files are nested beneath diagnostics/sm069/ without touching the original root index/assets. Published source is the narrow standalone program and reproducible recipe; production game source is inherited from the pinned public commit.
 
## Experimental limits
 
Eight order-balanced A/B pairs per scene; tracked and drift non-pressure routes, FULL64 deep negative control. Same scene/context inside each pair; actual RGBA pixel and draw count equality outside timers, retained program identities, responsive same-framebuffer calibration, valid non-disjoint EXT_disjoint_timer_query_webgl2 only. CPU submit times are separate, never treated as GPU completion. Diagnostic positive requires both non-pressure medians at least 10%, at least 7/8 favorable pairs per route, both order medians positive and FULL64 median within ±8%. This is directional workload evidence only, not sustained gameplay FPS. No independently verified representative hardware A/B improvement exists as of this build.
 
Independent software browser QA checked true opt-in and manual save, software fail-closed, trusted cancellation, bounded RAF and deterministic mock cleanup. Browser suspension is not controllable by page script; subsequent guards cancel rather than running hidden. Pixel parity and stable programs were verified in earlier exact native shader fixture; the v4 wiring preserves the exact shader source, adds bounded wait guards, and passed 7 mock unit checks. No synthetic test reports are distributed with the public page.
 
## Licenses
 
THREE.js and Vite runtime MIT notices in THIRD-PARTY-NOTICES.txt. Nine reused Poly Haven textures are CC0, exact provenance and hash list in CC0-SOURCES.md and SOURCES.json. These are general-purpose material maps, not assets copied from a reference video.
