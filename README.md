# Atomic IoT Lab

Browser 3D sandbox for assembling, wiring and programming an ESP32 rover.
Plain ES modules and an import map: no build step, runs on GitHub Pages.

Run locally: `python3 -m http.server` then open http://localhost:8000

## Roadmap
- [x] **1. Foundation** - scene, lighting, orbit/touch controls, terrain, rocks, responsive HUD
- [x] **2. Build mode** - `hardware/ComponentFactory.js`, `hardware/AssemblySystem.js`
- [x] **3. Diagram** - `diagram.html`: 2D circuit page with netlist checks; wires also drawn on the 3D rover
- [x] **4. Driving** - `simulation/PhysicsEngine.js`: differential drive, rock climb/block; manual drive pad
- [x] **5. Run mode** - `firmware/`: Arduino-style C++ subset, Serial, GPIO view, ultrasonic sensor
- [x] **6. Network mode** - `simulation/WifiSimulator.js`, `scene/WifiBooth.js`: RSSI, antenna gain, packets, cloud panel
- [ ] **7. Sensors and presets** - HC-SR04, servo, DHT22, OLED, three starter sketches

## Data flow
Assembly -> parts list -> wiring netlist -> firmware GPIO -> motor voltage -> physics -> sensors/Wi-Fi -> firmware

## Conventions
- 1 world unit = 1 m for distances. The rover is drawn oversized so it stays visible.
- `TerrainManager.query(x, z, radius)` is the only collision interface.
