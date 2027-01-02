# Asset Credits

All third-party assets used in **KAZE CIRCUIT** are CC0 (Public Domain):

## Third-Party CC0 Assets (Poly Haven)
- **Golden Hour Sky HDRI (`public/assets/sky_golden_hour.hdr`)**:
  *Evening Road 01 (Pure Sky)* by Jarod Guest & Sergej Majboroda — [Poly Haven](https://polyhaven.com/a/evening_road_01_puresky) (License: CC0 1.0 Universal)
- **Asphalt PBR Textures (`public/assets/asphalt_diff.jpg`, `asphalt_nor.jpg`, `asphalt_rough.jpg`)**:
  *Asphalt 02* by Dimitrios Savva & Rico Cilliers — [Poly Haven](https://polyhaven.com/a/asphalt_02) (License: CC0 1.0 Universal)
- **Terrain Grass & Gravel Textures (`public/assets/grass_diff.jpg`, `grass_nor.jpg`, `gravel_diff.jpg`)**:
  *Forest Ground 01* and *Aerial Grass Rock* — [Poly Haven](https://polyhaven.com/textures) (License: CC0 1.0 Universal)
- **Building & Footpath PBR Textures (`public/assets/pbr/`)**:
  *Brick Wall 04*, *Brushed Concrete 03*, *Concrete Tiles*, and *Concrete Pavement 02* (`diff`, `nor_gl`, `rough`, `ao`) — [Poly Haven](https://polyhaven.com/textures) (License: CC0 1.0 Universal)

## User-Provided 3D Vehicle Model
- **Koenigsegg Sports Coupe (`public/models/cars/Koenigsegg.glb`)**:
  Converted from user-supplied `Koenigsegg.fbx` (`uploads_files_2792345_Koenigsegg.fbx` / `.obj` / `.blend`, 42,887 triangles, separated `Body`, `FL`, `FR`, `RL`, `RR` meshes). Used for the player and 3 AI vehicles with distinct clearcoat liveries.

## Original Procedural / Code-Built Assets
- **Japanese Circuit Scenery & Props (`src/track/zones.ts`, `src/track/roadMesh.ts`)**: Built procedurally in Three.js using instanced geometry and original CanvasTextures (start/finish gantry, multi-story buildings, original neon signs, streetlamps, utility poles & catenary power lines, vending machines, sakura trees & falling petals, stone lanterns, vermilion torii gates, curve chevron signs, reflective lake, and Mount Fuji).
- **Audio (`src/audio/soundEngine.ts`)**: Synthesized in real time via Web Audio API.
