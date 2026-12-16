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

export const PRESETS = {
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
};
