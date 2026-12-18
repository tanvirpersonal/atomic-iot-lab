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
- [x] **7. Sensors and presets** - HC-SR04, servo, DHT22, OLED and starter sketches

## Use
1. Drive tab: **Quick setup** builds and wires the rover.
2. Drive with the arrows or WASD, or open **Run** and start an example.
3. **Network** shows signal strength and controls the rover through the virtual cloud.

## 3D Builder
**3D Builder** (top bar): a separate grid workspace. Add shapes, pick a material and colour, change size, turn, tilt, round and taper.
Tap to select, drag to move; shapes stack. **Send to Lab** puts a copy in the world, where it blocks the rover.

On phones the app runs sideways and full screen.

## Firmware support
A subset of Arduino C++: numbers, `String`, one-dimensional arrays, `if`, loops and functions.
No classes, structs or pointers. Library calls are simplified versions: `Serial`, `WiFi`, `http`, `mqtt`,
`Servo servo`, `DHT dht`, `Adafruit_SSD1306 display` (text only). Nothing is sent to the real internet.

## Data flow
Assembly -> parts list -> wiring netlist -> firmware GPIO -> motor voltage -> physics -> sensors/Wi-Fi -> firmware

## Conventions
- 1 world unit = 1 m for distances. The rover is drawn oversized so it stays visible.
- `TerrainManager.query(x, z, radius)` is the only collision interface.
