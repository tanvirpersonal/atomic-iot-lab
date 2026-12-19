/**
 * Compiles a subset of Arduino C++ into JavaScript generator functions, so delay()
 * can pause without freezing the page. User names are prefixed and only listed
 * built-ins can be called, so a sketch cannot reach the browser.
 */
const TYPES = new Set(['void', 'int', 'long', 'short', 'float', 'double', 'bool', 'boolean', 'byte', 'char', 'String',
  'unsigned', 'signed', 'uint8_t', 'uint16_t', 'uint32_t', 'int8_t', 'int16_t', 'int32_t', 'size_t']);
const CONSTANTS = { HIGH: 1, LOW: 0, SSD1306_SWITCHCAPVCC: 2, SSD1306_WHITE: 1, WL_IDLE_STATUS: 0, WL_NO_SSID_AVAIL: 1, WL_CONNECTED: 3, WL_DISCONNECTED: 6, INPUT: 0, OUTPUT: 1, INPUT_PULLUP: 2, LED_BUILTIN: 2, true: 1, false: 0 };
/** name: [minimum args, maximum args, result type] */
const BUILTINS = {
  pinMode: [2, 2, 'void'], digitalWrite: [2, 2, 'void'], digitalRead: [1, 1, 'int'], analogWrite: [2, 2, 'void'],
  analogRead: [1, 1, 'int'], millis: [0, 0, 'int'], micros: [0, 0, 'int'], pulseIn: [2, 3, 'int'], tone: [2, 3, 'void'], noTone: [1, 1, 'void'],
  map: [5, 5, 'int'], constrain: [3, 3, 'num'], min: [2, 2, 'num'], max: [2, 2, 'num'], abs: [1, 1, 'num'],
  isnan: [1, 1, 'bool'], random: [1, 2, 'int'], randomSeed: [1, 1, 'void'], delay: [1, 1, 'void'], delayMicroseconds: [1, 1, 'void'],
};
/** Library objects. method: [argument types, result type, waits for the network] */
const OBJECTS = {
  WiFi: { begin: [['String', 'String?'], 'void'], status: [[], 'int'], RSSI: [[], 'int'], localIP: [[], 'String'] },
  http: {
    begin: [['String'], 'void'], addHeader: [['String', 'String'], 'void'], end: [[], 'void'],
    POST: [['String'], 'int', true], GET: [[], 'int', true], getString: [[], 'String'],
  },
  mqtt: { setServer: [['String', 'int'], 'void'], connect: [['String'], 'bool'], publish: [['String', 'String'], 'bool', true] },
};
Object.assign(OBJECTS, {
  Wire: { begin: [['int?', 'int?'], 'void'] },
  servo: { attach: [['int'], 'void'], write: [['int'], 'void'], read: [[], 'int'] },
  dht: { begin: [[], 'void'], readTemperature: [[], 'float'], readHumidity: [[], 'float'] },
  display: {
    begin: [['int?', 'int?'], 'bool'], clearDisplay: [[], 'void'], display: [[], 'void'], setCursor: [['int', 'int'], 'void'],
    setTextSize: [['int'], 'void'], setTextColor: [['int'], 'void'], print: [['String'], 'void'], println: [['String?'], 'void'],
  },
});
/** Library types whose declarations are accepted. The listed ones must use that object name. */
const DECLARATIONS = new Set(['HTTPClient', 'WiFiClient', 'PubSubClient', 'Servo', 'DHT', 'Adafruit_SSD1306']);
const FIXED_NAMES = { Servo: 'servo', DHT: 'dht', Adafruit_SSD1306: 'display' };
const BINARY = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);

export class SketchError extends Error {
  constructor(message, line) {
    super(line ? `Line ${line}: ${message}` : message);
  }
}

function tokenize(source) {
  const pattern = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(\n)|([ \t\r]+)|(#[^\n]*)|("(?:\\.|[^"\\\n])*")|('(?:\\.|[^'\\\n])')|(0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[uUlLfF]*)|([A-Za-z_]\w*)|(<<=|>>=|\+\+|--|&&|\|\||==|!=|<=|>=|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|<<|>>|[-+*/%=<>!&|^~?:;,.(){}\[\]])/y;
  const tokens = [];
  const defines = new Map();
  let line = 1;
  while (pattern.lastIndex < source.length) {
    const start = pattern.lastIndex;
    const m = pattern.exec(source);
    if (!m) throw new SketchError(`unexpected character "${source[start]}"`, line);
    const [text, comment, newline, space, directive, string, char, number, word, punct] = m;
    if (comment) line += text.split('\n').length - 1;
    else if (newline) line++;
    else if (space) continue;
    else if (directive) {
      const define = /^#\s*define\s+([A-Za-z_]\w*)\s+(.+?)\s*(\/\/.*)?$/.exec(text);
      if (define) defines.set(define[1], tokenize(define[2]).slice(0, -1));
      else if (!/^#\s*include\s*[<"](Arduino|WiFi|HTTPClient|PubSubClient|Wire|Adafruit_GFX|Adafruit_SSD1306|DHT|ESP32Servo|Servo)\.h/.test(text)) throw new SketchError(`not supported: ${text}`, line);
    } else if (word && defines.has(word)) tokens.push(...defines.get(word).map((t) => ({ ...t, line })));
    else {
      const type = string ? 'string' : char ? 'char' : number ? 'number' : word ? 'word' : punct ? 'punct' : '';
      tokens.push({ type, text, line });
    }
  }
  tokens.push({ type: 'end', text: '', line });
  return tokens;
}

export function compile(source) {
  const tokens = tokenize(source);
  let at = 0;
  const functions = new Map();
  const scopes = [new Map()];
  let current = null; // function being compiled

  const peek = (offset = 0) => tokens[at + offset];
  const fail = (message, token = peek()) => { throw new SketchError(message, token.line); };
  const next = () => tokens[at++];
  const accept = (text) => (peek().text === text && peek().type !== 'string' ? next() : null);
  const expect = (text) => accept(text) ?? fail(`expected "${text}" before "${peek().text || 'end of file'}"`);
  const name = () => (peek().type === 'word' && !TYPES.has(peek().text) ? next().text : fail('expected a name'));
  const startsType = () => ['const', 'static', 'volatile'].includes(peek().text) || TYPES.has(peek().text);

  function parseType() {
    let constant = false;
    const words = [];
    while (startsType()) {
      const word = next().text;
      if (word === 'const') constant = true;
      else if (word !== 'static' && word !== 'volatile') words.push(word);
    }
    if (accept('const')) constant = true;
    let pointer = false;
    while (accept('*')) { pointer = true; accept('const'); }
    if (pointer && !words.includes('char')) fail('pointers are not supported');
    if (!words.length) fail('expected a type');
    const type = pointer || words.includes('String') ? 'String'
      : words.includes('float') || words.includes('double') ? 'float'
      : words.includes('void') ? 'void'
      : words.includes('char') ? 'char'
      : words.includes('bool') || words.includes('boolean') ? 'bool' : 'int';
    return { type, constant };
  }

  function declare(id, info) {
    const scope = scopes[scopes.length - 1];
    if (scope.has(id)) fail(`"${id}" is declared twice`);
    scope.set(id, info);
  }
  const lookup = (id) => {
    for (let i = scopes.length - 1; i >= 0; i--) if (scopes[i].has(id)) return scopes[i].get(id);
    return null;
  };

  const coerce = (value, type) => {
    if (value.type === 'void') fail('this function returns nothing');
    if (type === 'String') return value.type === 'String' ? value.js : `$r.text(${value.js},"${value.type}")`;
    if (value.type === 'String') fail('cannot use text as a number');
    if (type === 'int' || type === 'char') return value.type === 'float' || value.type === 'num' ? `Math.trunc(${value.js})` : `Number(${value.js})`;
    if (type === 'bool') return `Boolean(${value.js})`;
    return `Number(${value.js})`;
  };
  const truth = (value) => (value.type === 'String' || value.type === 'void' ? fail('a condition must be a number') : value.js);

  function args() {
    expect('(');
    const list = [];
    if (accept(')')) return list;
    do list.push(assignment()); while (accept(','));
    expect(')');
    return list;
  }

  function call(id, token) {
    const list = args();
    if (functions.has(id)) {
      const fn = functions.get(id);
      if (!current) fail('a global value cannot call your own function', token);
      if (list.length !== fn.params.length) fail(`${id}() needs ${fn.params.length} value(s)`, token);
      return { js: `(yield* $f_${id}(${list.map((v, i) => coerce(v, fn.params[i])).join(',')}))`, type: fn.type };
    }
    if (id === 'String' || id === 'int' || id === 'float') fail('use a variable instead of a cast', token);
    if (!Object.hasOwn(BUILTINS, id)) fail(`${id}() is not supported`, token);
    const [low, high, type] = BUILTINS[id];
    if (list.length < low || list.length > high) fail(`wrong number of values for ${id}()`, token);
    const values = list.map((v) => coerce(v, v.type === 'int' ? 'int' : 'float'));
    if (id === 'delay' || id === 'delayMicroseconds') {
      if (!current) fail('delay() must be inside a function', token);
      return { js: `(yield Math.max(0,${values[0]})${id === 'delay' ? '' : '/1000'})`, type };
    }
    let result = type;
    if (type === 'num') result = list.some((v) => v.type === 'float') ? 'float' : 'int';
    return { js: `$r.${id}(${values.join(',')})`, type: result };
  }

  function serial(token) {
    expect('.');
    const method = name();
    const list = args();
    if (method === 'begin' && list.length === 1) return { js: `$r.serialBegin(${coerce(list[0], 'int')})`, type: 'void' };
    if ((method === 'print' || method === 'println') && list.length <= 1) {
      const text = list.length ? coerce(list[0], 'String') : '""';
      return { js: `$r.print(${text}${method === 'println' ? '+"\\n"' : ''})`, type: 'void' };
    }
    return fail(`Serial.${method}() is not supported`, token);
  }

  function library(object, token) {
    expect('.');
    const method = name();
    if (!Object.hasOwn(OBJECTS[object], method)) fail(`${object}.${method}() is not supported`, token);
    const [params, type, waits] = OBJECTS[object][method];
    const list = args();
    const required = params.filter((p) => !p.endsWith('?')).length;
    if (list.length < required || list.length > params.length) fail(`wrong number of values for ${object}.${method}()`, token);
    const values = list.map((v, i) => coerce(v, params[i].replace('?', '')));
    const js = `$r.${object}_${method}(${values.join(',')})`;
    if (waits && !current) fail(`${object}.${method}() must be inside a function`, token);
    return { js: waits ? `(yield* ${js})` : js, type };
  }

  // "HTTPClient http;" needs no code. "DHT dht(4, DHT22);" records its pin.
  function skipObject() {
    const type = next().text;
    const wanted = FIXED_NAMES[type];
    if (wanted && peek().text !== wanted) fail(`name the ${type} object "${wanted}"`);
    let code = '';
    if (type === 'DHT') {
      name();
      expect('(');
      code = `$r.dht_pin(${coerce(assignment(), 'int')});`;
    }
    while (next().text !== ';') if (peek().type === 'end') fail('expected ";"');
    return code;
  }

  function primary() {
    const token = next();
    if (token.type === 'number') {
      const hex = /^0x/i.test(token.text);
      const float = !hex && /[.eEfF]/.test(token.text);
      return { js: String(Number(hex ? token.text : token.text.replace(/[uUlLfF]+$/, ''))), type: float ? 'float' : 'int' };
    }
    if (token.type === 'string') {
      let text;
      try { text = JSON.parse(token.text); } catch { fail('unsupported escape in text', token); }
      while (peek().type === 'string') text += JSON.parse(next().text);
      return { js: JSON.stringify(text), type: 'String' };
    }
    if (token.type === 'char') {
      const body = token.text.slice(1, -1);
      const value = body[0] === '\\' ? { n: '\n', t: '\t', r: '\r', 0: '\0' }[body[1]] ?? body[1] : body;
      return { js: String(value.charCodeAt(0)), type: 'char' };
    }
    if (token.text === '(') {
      if (startsType()) {
        const { type } = parseType();
        expect(')');
        return { js: coerce(unary(), type), type };
      }
      const inner = expression();
      expect(')');
      return { js: `(${inner.js})`, type: inner.type };
    }
    if (token.type !== 'word') fail(`unexpected "${token.text}"`, token);
    const id = token.text;
    if (id === 'Serial') return serial(token);
    if (Object.hasOwn(OBJECTS, id)) return library(id, token);
    if (Object.hasOwn(CONSTANTS, id)) return { js: String(CONSTANTS[id]), type: 'int' };
    if (id === 'String' && peek().text === '(') {
      const list = args();
      if (list.length !== 1) fail('String() takes one value', token);
      return { js: coerce(list[0], 'String'), type: 'String' };
    }
    if (peek().text === '(') return call(id, token);
    const variable = lookup(id);
    if (!variable) fail(`"${id}" was not declared`, token);
    if (variable.array) {
      if (!accept('[')) fail(`"${id}" is an array: use ${id}[index]`, token);
      const index = expression();
      expect(']');
      return { js: `$v_${id}[$r.index($v_${id},${coerce(index, 'int')})]`, type: variable.type, target: !variable.constant };
    }
    return { js: `$v_${id}`, type: variable.type, target: !variable.constant };
  }

  function postfix() {
    let value = primary();
    while (peek().text === '++' || peek().text === '--') {
      if (!value.target) fail('only a variable can be changed');
      value = { js: `${value.js}${next().text}`, type: value.type };
    }
    return value;
  }

  function unary() {
    const op = peek().text;
    if (op === '++' || op === '--') {
      next();
      const value = unary();
      if (!value.target) fail('only a variable can be changed');
      return { js: `${op}${value.js}`, type: value.type };
    }
    if (op === '!' || op === '-' || op === '+' || op === '~') {
      next();
      const value = unary();
      if (value.type === 'String') fail('cannot do that with text');
      return { js: `(${op} ${value.js})`, type: op === '!' ? 'bool' : value.type === 'float' ? 'float' : 'int' };
    }
    return postfix();
  }

  function combine(op, a, b) {
    if (a.type === 'void' || b.type === 'void') fail('this function returns nothing');
    const text = a.type === 'String' || b.type === 'String';
    if (text) {
      if (op === '+') return { js: `(${coerce(a, 'String')}+${coerce(b, 'String')})`, type: 'String' };
      if (op !== '==' && op !== '!=') fail(`cannot use "${op}" with text`);
    }
    const float = a.type === 'float' || b.type === 'float';
    if (['||', '&&', '==', '!=', '<', '>', '<=', '>='].includes(op)) {
      return { js: `(${a.js}${op === '==' ? '===' : op === '!=' ? '!==' : op}${b.js})`, type: 'bool' };
    }
    if ((op === '/' || op === '%') && !float) return { js: `$r.${op === '/' ? 'div' : 'mod'}(${a.js},${b.js})`, type: 'int' };
    return { js: `(${a.js}${op}${b.js})`, type: float ? 'float' : 'int' };
  }

  function binary(level = 0) {
    if (level === BINARY.length) return unary();
    let value = binary(level + 1);
    while (peek().type === 'punct' && BINARY[level].includes(peek().text)) {
      const op = next().text;
      const right = binary(level + 1);
      // Booleans compare as numbers, as in C++.
      const number = (v) => (v.type === 'bool' && (op === '==' || op === '!=') ? { js: `Number(${v.js})`, type: 'int' } : v);
      value = combine(op, number(value), number(right));
    }
    return value;
  }

  function assignment() {
    const value = binary();
    if (accept('?')) {
      const yes = assignment();
      expect(':');
      const no = assignment();
      const type = yes.type === no.type ? yes.type : yes.type === 'String' || no.type === 'String' ? 'String' : 'float';
      return { js: `(${truth(value)}?${coerce(yes, type)}:${coerce(no, type)})`, type };
    }
    if (peek().type !== 'punct' || !ASSIGN.has(peek().text)) return value;
    const op = next().text;
    if (!value.target) fail('cannot assign to this');
    let right = assignment();
    if (op !== '=') right = combine(op.slice(0, -1), { js: value.js, type: value.type }, right);
    return { js: `(${value.js}=${coerce(right, value.type)})`, type: value.type };
  }
  const expression = () => assignment();

  function declaration() {
    const { type, constant } = parseType();
    if (type === 'void') fail('a variable cannot be void');
    const parts = [];
    do {
      const id = name();
      const empty = type === 'String' ? '""' : type === 'bool' ? 'false' : '0';
      if (accept('[')) {
        const size = peek().text === ']' ? null : expression();
        expect(']');
        let items = null;
        if (accept('=')) {
          expect('{');
          items = [];
          while (!accept('}')) { items.push(coerce(assignment(), type)); accept(','); }
        }
        if (!size && !items) fail('an array needs a size or values');
        declare(id, { type, constant, array: true });
        parts.push(`$v_${id}=${size ? `$r.array(${coerce(size, 'int')},[${items ?? ''}],${empty})` : `[${items}]`}`);
      } else {
        const value = accept('=') ? coerce(assignment(), type) : empty;
        declare(id, { type, constant });
        parts.push(`$v_${id}=${value}`);
      }
    } while (accept(','));
    expect(';');
    return `let ${parts.join(',')};`;
  }

  // Every loop pass spends budget so a loop without delay() cannot freeze the page.
  const guard = 'if(--$r.budget<0)yield 0;';

  function block() {
    expect('{');
    scopes.push(new Map());
    let out = '';
    while (!accept('}')) out += statement();
    scopes.pop();
    return `{${out}}`;
  }

  function body() {
    if (peek().text === '{') return block();
    scopes.push(new Map());
    const out = statement();
    scopes.pop();
    return `{${out}}`;
  }

  function condition() {
    expect('(');
    const value = expression();
    expect(')');
    return truth(value);
  }

  function statement() {
    if (peek().type === 'end') fail('a "}" is missing');
    if (peek().text === '{') return block();
    if (accept(';')) return '';
    if (DECLARATIONS.has(peek().text)) return skipObject();
    if (startsType()) return declaration();
    if (accept('if')) {
      const test = condition();
      const then = body();
      return `if(${test})${then}${accept('else') ? `else ${body()}` : ''}`;
    }
    if (accept('while')) {
      const test = condition();
      current.loops++;
      const inner = body();
      current.loops--;
      return `while(${test}){${guard}${inner}}`;
    }
    if (accept('do')) {
      current.loops++;
      const inner = body();
      current.loops--;
      expect('while');
      const test = condition();
      expect(';');
      return `do{${guard}${inner}}while(${test});`;
    }
    if (accept('for')) {
      expect('(');
      scopes.push(new Map());
      let init = ';';
      if (startsType()) init = declaration();
      else if (!accept(';')) { init = `${expression().js};`; expect(';'); }
      const test = peek().text === ';' ? '' : truth(expression());
      expect(';');
      const step = peek().text === ')' ? '' : expression().js;
      expect(')');
      current.loops++;
      const inner = body();
      current.loops--;
      scopes.pop();
      return `for(${init}${test};${step}){${guard}${inner}}`;
    }
    if (peek().text === 'break' || peek().text === 'continue') {
      if (!current.loops) fail(`"${peek().text}" is only allowed inside a loop`);
      const word = next().text;
      expect(';');
      return `${word};`;
    }
    if (accept('return')) {
      if (accept(';')) return 'return 0;';
      const value = expression();
      expect(';');
      return `return ${current.type === 'void' ? fail('a void function returns nothing') : coerce(value, current.type)};`;
    }
    const value = expression();
    expect(';');
    return `${value.js};`;
  }

  // Arduino lets functions be used before they are written, so collect them first.
  for (let depth = 0; peek().type !== 'end';) {
    if (depth === 0 && startsType()) {
      const { type } = parseType();
      if (peek().type === 'word' && peek(1).text === '(') {
        const id = next().text;
        next();
        const params = [];
        while (startsType()) {
          const param = parseType().type;
          if (param !== 'void') { params.push(param); name(); }
          if (!accept(',')) break;
        }
        functions.set(id, { type, params });
      }
    } else {
      const text = next().text;
      if (text === '{') depth++;
      if (text === '}') depth--;
    }
  }
  at = 0;

  let out = '';
  while (peek().type !== 'end') {
    if (DECLARATIONS.has(peek().text)) { out += skipObject(); continue; }
    const start = at;
    const { type } = parseType();
    if (peek(1).text !== '(') {
      at = start;
      out += declaration();
      continue;
    }
    const id = name();
    const fn = functions.get(id);
    current = { type, loops: 0 };
    expect('(');
    scopes.push(new Map());
    const params = [];
    while (startsType()) {
      const param = parseType().type;
      if (param !== 'void') {
        const paramName = name();
        declare(paramName, { type: param });
        params.push(`$v_${paramName}`);
      }
      if (!accept(',')) break;
    }
    expect(')');
    out += `function* $f_${id}(${params}){${guard}${block()}${fn.type === 'void' ? '' : 'return 0;'}}`;
    scopes.pop();
    current = null;
  }
  for (const id of ['setup', 'loop']) {
    if (!functions.has(id)) throw new SketchError(`the sketch needs a ${id}() function`);
  }
  const factory = new Function('$r', `"use strict";${out}return {setup:$f_setup,loop:$f_loop};`);
  return (runtime) => factory(runtime);
}
