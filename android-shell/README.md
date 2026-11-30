# EXCLUSIVE AI — Android 11 Shell & Termux Lifecycle Integration

## Target Device
- Android 11 Tablet (ARM64 / aarch64)
- Termux installed from F-Droid (never Play Store legacy build)

## Required OS Permissions & Battery Optimization Setup
Android 11 enforces background execution limits and App Standby Buckets. **Background execution is never guaranteed by Android**, so EXCLUSIVE uses:
1. A persistent `ForegroundService` (`TermuxBridgeService.kt`) while Developer Studio is active.
2. `com.termux.permission.RUN_COMMAND` to launch `~/.exclusive/exclusive_bridge.mjs` inside Termux without requiring the user to open Termux manually.
3. Explicit user instruction to set **Battery Optimization -> Don't Optimize** for both **EXCLUSIVE AI** and **Termux** in Android Settings.
4. `allow-external-apps=true` in `~/.termux/termux.properties`.

## Localhost Security Model
- The Termux bridge binds strictly to `127.0.0.1:4789` (never `0.0.0.0`).
- A per-device 256-bit bearer token is stored in `~/.exclusive/bridge.token` (`chmod 600`).
- `MainActivity.kt` configures the Android WebView with a local loopback origin allowlist and never exposes the bridge token to untrusted third-party pages.
