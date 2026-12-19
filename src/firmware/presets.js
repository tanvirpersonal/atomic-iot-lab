const MOTORS = `// Pins match the Auto-wire circuit
const int ENA = 25, IN1 = 26, IN2 = 27;
const int ENB = 33, IN3 = 14, IN4 = 13;

void motors(int left, int right) {
  digitalWrite(IN1, left > 0);
  digitalWrite(IN2, left < 0);
  digitalWrite(IN3, right > 0);
  digitalWrite(IN4, right < 0);
  analogWrite(ENA, abs(left));
  analogWrite(ENB, abs(right));
}

void motorPins() {
  int pins[] = {ENA, IN1, IN2, ENB, IN3, IN4};
  for (int i = 0; i < 6; i++) pinMode(pins[i], OUTPUT);
}
`;

const WIFI = `#include <WiFi.h>
#include <HTTPClient.h>
`;

const CONNECT = `  WiFi.begin("AtomicBooth_AP", "atomic123");
  while (WiFi.status() != WL_CONNECTED) {
    delay(200);
    Serial.print(".");
  }
  Serial.println(" connected, " + String(WiFi.RSSI()) + " dBm");
`;

export const PRESETS = {
  telemetry: {
    label: 'Drive and Wi-Fi telemetry',
    code: `${WIFI}
${MOTORS}
HTTPClient http;
unsigned long lastSend = 0;

void setup() {
  Serial.begin(115200);
  motorPins();
${CONNECT}}

void loop() {
  // Drive a wide circle and report once a second without stopping.
  motors(200, 140);
  if (millis() - lastSend > 1000) {
    lastSend = millis();
    http.begin("http://cloud.atomic/telemetry");
    int code = http.POST("{\\"rssi\\":" + String(WiFi.RSSI()) + "}");
    Serial.println("POST " + String(code));
    http.end();
  }
  delay(20);
}
`,
  },
  cloud: {
    label: 'Cloud remote control',
    code: `${WIFI}
${MOTORS}
HTTPClient http;

void setup() {
  Serial.begin(115200);
  motorPins();
${CONNECT}}

void loop() {
  http.begin("http://cloud.atomic/shadow");
  if (http.GET() == 200) {
    String cmd = http.getString();
    if (cmd == "forward") motors(200, 200);
    else if (cmd == "back") motors(-200, -200);
    else if (cmd == "left") motors(-160, 160);
    else if (cmd == "right") motors(160, -160);
    else motors(0, 0);
  } else {
    motors(0, 0);  // no link: stop safely
    Serial.println("No link");
  }
  http.end();
  delay(150);
}
`,
  },
  square: {
    label: 'Drive a square',
    code: `${MOTORS}
void setup() {
  Serial.begin(115200);
  motorPins();
}

void loop() {
  for (int side = 1; side <= 4; side++) {
    Serial.println("Side " + String(side));
    motors(180, 180);   // forward
    delay(1500);
    motors(-160, 160);  // turn left
    delay(1100);
  }
  motors(0, 0);
  delay(1000);
}
`,
  },
  avoid: {
    label: 'Avoid boulders (HC-SR04)',
    code: `${MOTORS}
const int TRIG = 18, ECHO = 19;

int distanceCm() {
  digitalWrite(TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  long us = pulseIn(ECHO, HIGH);
  if (us == 0) return 400;  // nothing in range
  return us / 58;
}

void setup() {
  Serial.begin(115200);
  motorPins();
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
}

// The beam is narrow, so a rock can catch a corner unseen. If the reading
// stops changing while driving, the rover is probably stuck.
int lastCm = 0;
int same = 0;

void escape() {
  motors(-170, -170);
  delay(600);
  if (random(2) == 0) motors(-170, 170);
  else motors(170, -170);
  delay(random(500, 1100));
  same = 0;
}

void loop() {
  int cm = distanceCm();
  if (abs(cm - lastCm) < 3) same++;
  else same = 0;
  lastCm = cm;

  if (cm < 150) {
    Serial.println("Obstacle at " + String(cm) + " cm, turning");
    escape();
  } else if (same > 20) {
    Serial.println("Stuck, backing out");
    escape();
  } else {
    motors(170, 170);
  }
  delay(50);
}
`,
  },
  sensors: {
    label: 'Sensors, OLED and servo',
    code: `#include <Wire.h>
#include <Adafruit_SSD1306.h>
#include <DHT.h>
#include <ESP32Servo.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);
DHT dht(4, DHT22);
Servo servo;

int angle = 0;
int turn = 30;

void setup() {
  Serial.begin(115200);
  dht.begin();
  servo.attach(23);
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) Serial.println("OLED not found");
  display.setTextColor(SSD1306_WHITE);
}

void loop() {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (isnan(t)) Serial.println("DHT22 not found");
  else Serial.println(String(t) + " C, " + String(h) + " %");

  display.clearDisplay();
  display.setCursor(0, 0);
  display.setTextSize(2);
  display.println(String(t) + " C");
  display.println(String(h) + " %");
  display.setTextSize(1);
  display.println("Servo " + String(angle));
  display.display();

  servo.write(angle);
  angle += turn;
  if (angle >= 180 || angle <= 0) turn = -turn;
  delay(500);
}
`,
  },
  blink: {
    label: 'Blink the onboard LED',
    code: `const int LED = 2;
int count = 0;

void setup() {
  Serial.begin(115200);
  pinMode(LED, OUTPUT);
}

void loop() {
  digitalWrite(LED, HIGH);
  delay(500);
  digitalWrite(LED, LOW);
  delay(500);
  count++;
  Serial.println("Blink " + String(count));
}
`,
  },
  parts: {
    label: 'Button, LED and buzzer (placed parts)',
    code: `// Pins match Auto-wire for placed parts: LED D32, buzzer D15, button D5
const int LED = 32, BUZZER = 15, BUTTON = 5;
int presses = 0;
int last = 1;

void setup() {
  Serial.begin(115200);
  pinMode(LED, OUTPUT);
  pinMode(BUZZER, OUTPUT);
  pinMode(BUTTON, INPUT_PULLUP);
}

void loop() {
  int now = digitalRead(BUTTON); // LOW while the button is held
  digitalWrite(LED, now == 0);
  if (now == 0) tone(BUZZER, 880); else noTone(BUZZER);
  if (last == 1 && now == 0) {
    presses++;
    Serial.println("Pressed " + String(presses));
  }
  last = now;
  delay(20);
}
`,
  },
};
