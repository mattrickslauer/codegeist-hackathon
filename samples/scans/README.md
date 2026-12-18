# Sample LiDAR scans

Two real scans captured on an iPhone 17 Pro with **Scaniverse** (mesh mode), exported as **GLB** (glTF 2.0 binary). Upload either one to a site in **Settings → LiDAR scans** to see a real scan as the site's 3D model, and pin a decision to a spot on it.

| File | Size | Triangles | Vertices | Extent x × y × z (m, Y-up) | SHA-256 |
|---|---|---|---|---|---|
| `scaniverse-2026-11-07-1225.glb` | 17.0 MB | 187,275 | 128,842 | 7.02 × 4.85 × 7.06 | `cedf9695…bd6f5c` |
| `scaniverse-2026-11-07-1232.glb` | 19.1 MB | 179,958 | 111,516 | 8.69 × 4.26 × 7.38 | `21936364…6b5058` |

Each file has one mesh with one embedded JPEG texture, and no compression extensions, so three.js loads it with no extra decoders. The full-resolution scan renders textured at about 60 FPS inside Jira.

**How the upload works:** files this size are far above Forge's 500 KB `invoke` limit. The browser therefore hashes each file and uploads it **directly to Forge Object Store** through a pre-signed URL; no function ever handles the bytes. A 17 MB scan uploads in about 4 s. Scans are stored by content hash, so the same file is never stored twice. The size limit is 200 MB per scan.

Other capture apps that export GLB or glTF work too, for example 3D Scanner App and Polycam.
